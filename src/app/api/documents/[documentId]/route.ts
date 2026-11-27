import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { documents, documentChunks } from '@/lib/db/schema/documents';
import { eq, sql } from 'drizzle-orm';
import fs from 'fs/promises';
import path from 'path';
import { requireAuth, requireDocumentAccess } from '@/lib/api/auth-guard';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ documentId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { documentId } = await params;
  const access = await requireDocumentAccess(documentId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const countRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(documentChunks)
      .where(eq(documentChunks.documentId, documentId));

    return NextResponse.json({
      document: {
        ...access.document,
        chunkCount: Number(countRows[0]?.count ?? 0),
      },
    });
  } catch (error) {
    console.error('Error getting document:', error);
    return NextResponse.json({ error: 'Failed to get document' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ documentId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { documentId } = await params;
  const access = await requireDocumentAccess(documentId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    if (access.document.storageKey) {
      const uploadsRoot = path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'uploads');
      const targetPath = path.resolve(/*turbopackIgnore: true*/ process.cwd(), access.document.storageKey);
      if (targetPath.startsWith(`${uploadsRoot}${path.sep}`)) {
        await fs.unlink(targetPath).catch(() => {});
      }
    }

    await db.delete(documents).where(eq(documents.id, documentId));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting document:', error);
    return NextResponse.json({ error: 'Failed to delete document' }, { status: 500 });
  }
}
