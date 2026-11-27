import { db } from '@/lib/db';
import { memories } from '@/lib/db/schema/memories';
import { and, eq } from 'drizzle-orm';
import { isSecretLike, redactSecrets } from './secret-denylist';
import { isValidUuid } from '@/lib/api/auth-guard';

/**
 * Safely saves or updates a memory entry after rejecting secret-like keys/values
 * and validating scope identifiers.
 */
export async function saveMemory(
  scope: 'global' | 'workspace' | 'project' | 'conversation',
  scopeId: string | null,
  key: string,
  value: unknown,
  source: 'user' | 'agent_extracted',
): Promise<boolean> {
  if (!key.trim() || value === undefined) {
    return false;
  }

  if (!scopeId || !isValidUuid(scopeId)) {
    return false;
  }

  if (isSecretLike(key, value)) {
    console.warn(`[Memory] Rejected potential secret in memory key: ${key}`);
    return false;
  }

  const sanitizedValue =
    typeof value === 'string'
      ? redactSecrets(value)
      : JSON.parse(redactSecrets(JSON.stringify(value)));

  const existing = await db.query.memories.findFirst({
    where: and(
      eq(memories.scope, scope),
      eq(memories.scopeId, scopeId),
      eq(memories.key, key.trim()),
    ),
  });

  if (existing) {
    await db
      .update(memories)
      .set({ value: sanitizedValue, source, updatedAt: new Date() })
      .where(eq(memories.id, existing.id));
  } else {
    await db.insert(memories).values({
      scope,
      scopeId,
      key: key.trim(),
      value: sanitizedValue,
      source,
    });
  }

  return true;
}

/**
 * Extracts explicit structured memory tags from assistant output when present,
 * filtering secrets before persisting.
 */
export async function extractMemories(
  content: string,
  conversationId: string,
  projectId?: string,
): Promise<number> {
  if (!content || !isValidUuid(conversationId)) return 0;

  let savedCount = 0;
  const tagRegex = /<memory\s+key="([a-zA-Z0-9_.-]{1,64})"[^>]*>([\s\S]*?)<\/memory>/g;

  for (const match of content.matchAll(tagRegex)) {
    const key = match[1]?.trim();
    const val = match[2]?.trim();
    if (!key || !val) continue;
    const saved = await saveMemory('conversation', conversationId, key, val, 'agent_extracted');
    if (saved) savedCount++;
    if (savedCount >= 5) break;
  }

  void projectId;
  return savedCount;
}
