import { db } from '@/lib/db';
import { documentChunks, documents } from '@/lib/db/schema/documents';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { embedQuery } from './embedder';
import { isValidUuid } from '@/lib/api/auth-guard';

export interface RetrievedChunk {
  content: string;
  documentId: string;
  filename: string;
  pageNumber: number | null;
  sectionPath: string | null;
  similarity: number;
}

export async function retrieveChunks(
  query: string,
  projectId: string,
  options: { topK?: number; minSimilarity?: number } = {},
): Promise<RetrievedChunk[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery || !isValidUuid(projectId)) {
    return [];
  }

  const rawTopK = options.topK ?? 5;
  const topK = Number.isFinite(rawTopK) ? Math.min(50, Math.max(1, Math.floor(rawTopK))) : 5;
  const rawMinSim = options.minSimilarity ?? 0.25;
  const minSimilarity = Number.isFinite(rawMinSim) ? Math.min(1, Math.max(-1, rawMinSim)) : 0.25;

  const queryEmbedding = await embedQuery(cleanQuery);
  if (
    queryEmbedding.length !== 384 ||
    queryEmbedding.some((v) => typeof v !== 'number' || !Number.isFinite(v))
  ) {
    return [];
  }

  const embeddingString = `[${queryEmbedding.join(',')}]`;
  const similarityScore = sql<number>`1 - (${documentChunks.embedding} <=> ${embeddingString}::vector)`;

  const results = await db
    .select({
      content: documentChunks.content,
      documentId: documentChunks.documentId,
      filename: documents.filename,
      pageNumber: documentChunks.pageNumber,
      sectionPath: documentChunks.sectionPath,
      similarity: similarityScore,
    })
    .from(documentChunks)
    .innerJoin(documents, eq(documentChunks.documentId, documents.id))
    .where(
      and(
        eq(documents.projectId, projectId),
        eq(documents.status, 'ready'),
        isNotNull(documentChunks.embedding),
      ),
    )
    .orderBy(sql`${documentChunks.embedding} <=> ${embeddingString}::vector`)
    .limit(topK);

  return results.filter((row) => typeof row.similarity === 'number' && row.similarity >= minSimilarity);
}
