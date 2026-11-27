import { z } from 'zod';
import { Tool } from '../types';
import { retrieveChunks } from '@/lib/documents/retriever';
import { db } from '@/lib/db';
import { projects, workspaceMembers } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { isValidUuid } from '@/lib/api/auth-guard';

const inputSchema = z.object({
  query: z.string().min(1).max(1000).describe('The semantic search query'),
  projectId: z.string().uuid().optional().describe('The project ID to search within'),
  topK: z.number().int().min(1).max(20).optional().default(5).describe('Number of results to retrieve'),
});

type Input = z.infer<typeof inputSchema>;

interface ChunkResult {
  content: string;
  documentId: string;
  filename: string;
  pageNumber: number | null;
  sectionPath: string | null;
  similarity: number;
}

/**
 * File search tool using vector similarity search (RAG) scoped to verified workspace projects.
 */
export const fileSearchTool: Tool<Input, { chunks: ChunkResult[] }> = {
  name: 'file_search',
  description: 'Searches project documents semantically using RAG vector search.',
  permissionScope: 'read_only',
  inputSchema,
  execute: async (input, ctx) => {
    const targetProjectId = input.projectId || ctx.projectId;
    if (!targetProjectId || !isValidUuid(targetProjectId)) {
      throw new Error('A valid projectId is required for file_search');
    }

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, targetProjectId),
    });
    if (!project) {
      throw new Error('Project not found');
    }

    const member = await db.query.workspaceMembers.findFirst({
      where: and(
        eq(workspaceMembers.workspaceId, project.workspaceId),
        eq(workspaceMembers.userId, ctx.userId),
      ),
    });
    if (!member) {
      throw new Error('Forbidden: you do not have access to this project');
    }

    const chunks = await retrieveChunks(input.query, targetProjectId, {
      topK: input.topK,
      minSimilarity: 0.2,
    });

    return { chunks };
  },
};
