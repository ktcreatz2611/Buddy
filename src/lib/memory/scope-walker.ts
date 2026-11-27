import { and, desc, eq, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import { memories } from '@/lib/db/schema/memories';
import { isValidUuid } from '@/lib/api/auth-guard';

export interface ScopedMemory {
  id: string;
  scope: 'global' | 'workspace' | 'project' | 'conversation';
  scopeId: string | null;
  key: string;
  value: unknown;
  source: 'user' | 'agent_extracted';
}

const SCOPE_PRIORITY: Record<ScopedMemory['scope'], number> = {
  conversation: 1,
  project: 2,
  workspace: 3,
  global: 4,
};

/**
 * Walks memories from narrowest scope (conversation) to broadest (user's global scope),
 * deduplicating overridden keys and fitting deterministically within the token budget.
 */
export async function walkMemories(options: {
  userId?: string;
  conversationId?: string;
  projectId?: string;
  workspaceId?: string;
  maxTokens?: number;
}): Promise<ScopedMemory[]> {
  const { userId, conversationId, projectId, workspaceId } = options;
  const maxTokens = Math.max(0, options.maxTokens ?? 2000);
  if (maxTokens === 0) return [];

  const conditions = [];

  if (userId && isValidUuid(userId)) {
    conditions.push(and(eq(memories.scope, 'global'), eq(memories.scopeId, userId)));
  }
  if (workspaceId && isValidUuid(workspaceId)) {
    conditions.push(and(eq(memories.scope, 'workspace'), eq(memories.scopeId, workspaceId)));
  }
  if (projectId && isValidUuid(projectId)) {
    conditions.push(and(eq(memories.scope, 'project'), eq(memories.scopeId, projectId)));
  }
  if (conversationId && isValidUuid(conversationId)) {
    conditions.push(and(eq(memories.scope, 'conversation'), eq(memories.scopeId, conversationId)));
  }

  if (conditions.length === 0) {
    return [];
  }

  const allMemories = await db.query.memories.findMany({
    where: or(...conditions),
    orderBy: [desc(memories.updatedAt), desc(memories.id)],
  });

  // Sort narrowest-first so more specific scopes override broader scopes and survive tight budgets
  const sorted = [...allMemories].sort((a, b) => {
    const pDiff = (SCOPE_PRIORITY[a.scope] ?? 99) - (SCOPE_PRIORITY[b.scope] ?? 99);
    if (pDiff !== 0) return pDiff;
    const tDiff = b.updatedAt.getTime() - a.updatedAt.getTime();
    if (tDiff !== 0) return tDiff;
    return a.id.localeCompare(b.id);
  });

  const seenKeys = new Set<string>();
  const selectedMemories: ScopedMemory[] = [];
  let currentTokens = 0;

  for (const memory of sorted) {
    if (seenKeys.has(memory.key)) continue;

    const valStr = memory.value === undefined ? 'null' : JSON.stringify(memory.value);
    const formattedLine = `- ${memory.key}: ${valStr}\n`;
    const estimatedTokens = Math.ceil(formattedLine.length / 4);

    if (currentTokens + estimatedTokens > maxTokens) {
      // Skip oversized entry without aborting smaller subsequent entries
      continue;
    }

    seenKeys.add(memory.key);
    selectedMemories.push(memory as ScopedMemory);
    currentTokens += estimatedTokens;
  }

  return selectedMemories;
}
