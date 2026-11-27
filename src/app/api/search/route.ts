import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { retrieveChunks } from '@/lib/documents/retriever';
import { parseJson, requireAuth, requireProjectAccess } from '@/lib/api/auth-guard';

const searchSchema = z.object({
  query: z.string().trim().min(1).max(2000),
  projectId: z.string().uuid(),
  topK: z.number().int().min(1).max(20).optional().default(5),
  minSimilarity: z.number().min(0).max(1).optional().default(0.2),
});

export async function POST(req: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(req, searchSchema);
  if ('response' in parsed) return parsed.response;

  const { query, projectId, topK, minSimilarity } = parsed.data;

  const access = await requireProjectAccess(projectId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const chunks = await retrieveChunks(query, projectId, { topK, minSimilarity });
    return NextResponse.json({ results: chunks });
  } catch (error) {
    console.error('Search error:', error);
    return NextResponse.json({ error: 'Search failed' }, { status: 500 });
  }
}
