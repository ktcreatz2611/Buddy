import { Worker, Job } from 'bullmq';
import { createBullMQConnection } from '@/lib/redis';
import { db } from '@/lib/db';
import { documents, documentChunks } from '@/lib/db/schema/documents';
import { credentials, projects, providers } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { DocumentProcessingJobData } from './queues';
import { parseDocument } from '@/lib/documents/parser';
import { chunkDocument } from '@/lib/documents/chunker';
import { embedTexts } from '@/lib/documents/embedder';
import { decryptApiKey } from '@/lib/security/encryption';
import fs from 'fs/promises';
import path from 'path';

function resolveSafeUploadPath(storageKey: string): string {
  const uploadsRoot = path.resolve(process.cwd(), 'uploads');
  const resolved = path.resolve(process.cwd(), storageKey);
  if (!resolved.startsWith(`${uploadsRoot}${path.sep}`)) {
    throw new Error('Invalid storage path outside uploads directory');
  }
  return resolved;
}

export async function processDocumentJob(job: Job<DocumentProcessingJobData>): Promise<void> {
  const { documentId } = job.data;

  try {
    const doc = await db.query.documents.findFirst({
      where: eq(documents.id, documentId),
    });

    if (!doc || !doc.storageKey) {
      throw new Error('Document not found or missing storage key');
    }

    const filePath = resolveSafeUploadPath(doc.storageKey);
    const buffer = await fs.readFile(filePath);

    const parsed = await parseDocument(buffer, doc.mimeType || 'application/octet-stream', doc.filename);
    const chunks = chunkDocument(parsed);

    // Check if workspace has OpenAI or Google embedding credentials configured
    let embeddingProvider: { type: 'openai' | 'google'; apiKey: string } | undefined;
    const project = await db.query.projects.findFirst({ where: eq(projects.id, doc.projectId) });
    if (project) {
      const creds = await db
        .select({ type: providers.type, key: credentials.encryptedApiKey })
        .from(credentials)
        .innerJoin(providers, eq(credentials.providerId, providers.id))
        .where(and(eq(credentials.workspaceId, project.workspaceId), eq(providers.isEnabled, true)));

      const preferred = creds.find((c) => c.type === 'openai') ?? creds.find((c) => c.type === 'google');
      if (preferred && (preferred.type === 'openai' || preferred.type === 'google')) {
        try {
          embeddingProvider = { type: preferred.type, apiKey: decryptApiKey(preferred.key) };
        } catch {
          embeddingProvider = undefined;
        }
      }
    }

    // Clear prior chunks before inserting so retries never duplicate chunks
    await db.delete(documentChunks).where(eq(documentChunks.documentId, documentId));

    if (chunks.length > 0) {
      const texts = chunks.map((c) => c.content);
      const embeddings = await embedTexts(texts, embeddingProvider);

      const chunksToInsert = chunks.map((chunk, idx) => ({
        documentId,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        pageNumber: chunk.pageNumber ?? null,
        sectionPath: chunk.sectionPath ?? null,
        tokenCount: chunk.tokenCount,
        embedding: embeddings[idx],
      }));

      for (let i = 0; i < chunksToInsert.length; i += 100) {
        await db.insert(documentChunks).values(chunksToInsert.slice(i, i + 100));
      }
    }

    await db
      .update(documents)
      .set({
        status: 'ready',
        pageCount: parsed.pageCount || null,
        metadata: parsed.metadata ? JSON.parse(JSON.stringify(parsed.metadata)) : null,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));
  } catch (error) {
    console.error(`[DocumentWorker] Error processing document ${documentId}:`, error);

    await db
      .update(documents)
      .set({
        status: 'error',
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));

    throw error;
  }
}

export function createDocumentProcessingWorker(): Worker<DocumentProcessingJobData> {
  return new Worker<DocumentProcessingJobData>('document-processing', processDocumentJob, {
    connection: createBullMQConnection(),
    concurrency: 3,
  });
}
