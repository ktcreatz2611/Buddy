import { redis } from '@/lib/redis';
import { db } from '@/lib/db';
import { conversations } from '@/lib/db/schema/conversations';
import { messages, type MessageContentBlock } from '@/lib/db/schema/messages';
import { eq } from 'drizzle-orm';
import { redactSecrets } from './secret-denylist';

export interface ConversationSummary {
  summary: string;
  messageCount: number;
  lastMessageId: string;
  tokenCount: number;
}

function renderMessageBlocks(content: MessageContentBlock[] | unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .map((c) => {
      if (!c || typeof c !== 'object') return '';
      if (c.type === 'text' && typeof c.text === 'string') return c.text;
      if (c.type === 'code' && typeof c.code === 'string') return `\`\`\`${c.language || ''}\n${c.code}\n\`\`\``;
      if (c.type === 'tool_call') return `[tool_call:${c.name || 'tool'}]`;
      if (c.type === 'tool_result') return `[tool_result]`;
      return `[${c.type || 'block'}]`;
    })
    .filter(Boolean)
    .join(' ');
}

/**
 * Generates or retrieves a branch-aware summary of older messages along the active tree path
 * (excluding the most recent `recentWindow` messages so recent turns are never duplicated).
 */
export async function getOrCreateSummary(
  conversationId: string,
  options?: { forceRefresh?: boolean; summaryInterval?: number; recentWindow?: number; leafId?: string | null },
): Promise<ConversationSummary | null> {
  const forceRefresh = options?.forceRefresh ?? false;
  const summaryInterval = Math.max(1, options?.summaryInterval ?? 10);
  const recentWindow = Math.max(2, options?.recentWindow ?? 8);

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.id, conversationId),
  });

  const activeLeafId = options?.leafId !== undefined ? options.leafId : conversation?.activeLeafId;
  if (!activeLeafId) return null;

  const cacheKey = `summary:${conversationId}:${activeLeafId}`;

  let cachedSummary: ConversationSummary | null = null;
  if (!forceRefresh) {
    try {
      const data = await redis.get(cacheKey);
      if (data) {
        cachedSummary = JSON.parse(data) as ConversationSummary;
      }
    } catch {
      cachedSummary = null;
    }
  }

  const allMessages = await db.query.messages.findMany({
    where: eq(messages.conversationId, conversationId),
  });
  if (allMessages.length === 0) return null;

  const msgMap = new Map(allMessages.map((m) => [m.id, m]));
  const branchPath: typeof allMessages = [];
  const visited = new Set<string>();
  let currentId: string | null = activeLeafId;

  while (currentId && msgMap.has(currentId) && !visited.has(currentId)) {
    visited.add(currentId);
    const msg: (typeof allMessages)[number] | undefined = msgMap.get(currentId);
    if (!msg) break;
    if (msg.status === 'complete' && msg.role !== 'system') {
      branchPath.unshift(msg);
    }
    currentId = msg.parentId;
  }

  // Only summarize older history beyond the recent window
  if (branchPath.length <= recentWindow) {
    return null;
  }

  const olderMessages = branchPath.slice(0, branchPath.length - recentWindow);
  const lastOlder = olderMessages[olderMessages.length - 1];

  if (
    cachedSummary &&
    !forceRefresh &&
    cachedSummary.lastMessageId === lastOlder.id &&
    olderMessages.length - cachedSummary.messageCount < summaryInterval
  ) {
    return cachedSummary;
  }

  const rawLines = olderMessages
    .slice(-20)
    .map((m) => {
      const text = renderMessageBlocks(m.content).slice(0, 400);
      return `${m.role}: ${text}`;
    })
    .filter(Boolean);

  const summaryText = redactSecrets(`Earlier branch summary (${olderMessages.length} prior turns):\n${rawLines.join('\n')}`);
  const tokenCount = Math.ceil(summaryText.length / 4);

  const newSummary: ConversationSummary = {
    summary: summaryText,
    messageCount: olderMessages.length,
    lastMessageId: lastOlder.id,
    tokenCount,
  };

  try {
    await redis.set(cacheKey, JSON.stringify(newSummary), 'EX', 60 * 60 * 24 * 7);
  } catch {
    // Non-fatal if Redis cache write fails
  }

  return newSummary;
}
