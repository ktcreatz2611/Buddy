import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { documents, documentChunks } from '@/lib/db/schema/documents';
import { documentProcessingQueue } from '@/lib/worker/queues';
import { fileTypeFromBuffer } from 'file-type';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs/promises';
import path from 'path';
import { eq, desc, inArray, sql } from 'drizzle-orm';
import { requireAuth, requireProjectAccess } from '@/lib/api/auth-guard';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

const ALLOWED_BINARY_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/zip', // some docx/xlsx files sniff as zip
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const ALLOWED_TEXT_EXTS = new Set(['txt', 'md', 'markdown', 'csv', 'json']);

function isPlainTextBuffer(buffer: Buffer): boolean {
  const sample = Math.min(buffer.length, 8192);
  for (let i = 0; i < sample; i++) {
    if (buffer[i] === 0) return false;
  }
  return true;
}

export async function POST(req: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  let diskPath: string | null = null;

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const projectId = formData.get('projectId') as string | null;

    if (!file || !projectId) {
      return NextResponse.json({ error: 'Missing file or projectId' }, { status: 400 });
    }

    const access = await requireProjectAccess(projectId, authResult.userId);
    if ('response' in access) return access.response;

    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'File size must be between 1 byte and 50MB' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const typeInfo = await fileTypeFromBuffer(buffer);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';

    let resolvedMime = typeInfo?.mime || file.type || 'application/octet-stream';

    if (typeInfo) {
      if (!ALLOWED_BINARY_MIMES.has(typeInfo.mime)) {
        return NextResponse.json({ error: `Unsupported binary file type: ${typeInfo.mime}` }, { status: 400 });
      }
      if (typeInfo.mime === 'application/zip' && ext !== 'docx' && ext !== 'xlsx') {
        return NextResponse.json({ error: 'Raw ZIP archives are not supported' }, { status: 400 });
      }
      if (ext === 'docx') {
        resolvedMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      } else if (ext === 'xlsx') {
        resolvedMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      }
    } else {
      if (!ALLOWED_TEXT_EXTS.has(ext) || !isPlainTextBuffer(buffer)) {
        return NextResponse.json({ error: `Unsupported or binary file for extension .${ext}` }, { status: 400 });
      }
      if (ext === 'csv') resolvedMime = 'text/csv';
      else if (ext === 'json') resolvedMime = 'application/json';
      else if (ext === 'md' || ext === 'markdown') resolvedMime = 'text/markdown';
      else resolvedMime = 'text/plain';
    }

    const uuid = uuidv4();
    const sanitizedFilename = path.basename(file.name).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'upload';
    const uploadsRoot = path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'uploads');
    const storageDir = path.resolve(/*turbopackIgnore: true*/ uploadsRoot, projectId);
    const targetFile = path.resolve(/*turbopackIgnore: true*/ storageDir, `${uuid}-${sanitizedFilename}`);

    if (!targetFile.startsWith(`${uploadsRoot}${path.sep}`)) {
      return NextResponse.json({ error: 'Invalid upload path' }, { status: 400 });
    }

    await fs.mkdir(storageDir, { recursive: true });
    await fs.writeFile(targetFile, buffer);
    diskPath = targetFile;

    const storageKey = path.posix.join('uploads', projectId, `${uuid}-${sanitizedFilename}`);

    const [doc] = await db
      .insert(documents)
      .values({
        projectId,
        filename: path.basename(file.name),
        mimeType: resolvedMime,
        sizeBytes: file.size,
        storageKey,
        status: 'processing',
      })
      .returning();

    await documentProcessingQueue.add('process-document', {
      documentId: doc.id,
      projectId,
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (error) {
    if (diskPath) {
      await fs.unlink(diskPath).catch(() => {});
    }
    console.error('Upload error:', error);
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const projectId = req.nextUrl.searchParams.get('projectId');
  if (!projectId) {
    return NextResponse.json({ error: 'projectId is required' }, { status: 400 });
  }

  const access = await requireProjectAccess(projectId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const docs = await db.query.documents.findMany({
      where: eq(documents.projectId, projectId),
      orderBy: [desc(documents.createdAt)],
    });

    const docIds = docs.map((d) => d.id);
    const chunkCountMap = new Map<string, number>();

    if (docIds.length > 0) {
      const counts = await db
        .select({
          documentId: documentChunks.documentId,
          count: sql<number>`count(*)::int`,
        })
        .from(documentChunks)
        .where(inArray(documentChunks.documentId, docIds))
        .groupBy(documentChunks.documentId);

      for (const row of counts) {
        chunkCountMap.set(row.documentId, Number(row.count) || 0);
      }
    }

    const enriched = docs.map((d) => ({
      ...d,
      chunkCount: chunkCountMap.get(d.id) ?? 0,
    }));

    return NextResponse.json({ documents: enriched });
  } catch (error) {
    console.error('List docs error:', error);
    return NextResponse.json({ error: 'Failed to list documents' }, { status: 500 });
  }
}
