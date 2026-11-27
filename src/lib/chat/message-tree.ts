import { db } from '@/lib/db';
import { conversations, messages } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';

export async function getActiveBranchMessages(conversationId: string, leafIdOverride?: string | null) {
  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.id, conversationId),
  });
  if (!conversation) return [];

  const allMessages = await db.query.messages.findMany({
    where: eq(messages.conversationId, conversationId),
  });

  const childrenMap = new Map<string | null, typeof allMessages>();
  for (const msg of allMessages) {
    const key = msg.parentId ?? null;
    const list = childrenMap.get(key) ?? [];
    list.push(msg);
    childrenMap.set(key, list);
  }

  for (const [, list] of childrenMap) {
    list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  const messagesMap = new Map(allMessages.map((m) => [m.id, m]));
  const activeMessages = [];
  const visited = new Set<string>();

  let currentId = leafIdOverride !== undefined ? leafIdOverride : conversation.activeLeafId;
  while (currentId && messagesMap.has(currentId) && !visited.has(currentId)) {
    visited.add(currentId);
    const msg = messagesMap.get(currentId)!;
    const siblingsList = childrenMap.get(msg.parentId ?? null) ?? [msg];
    const siblingIds = siblingsList.map((s) => s.id);
    const siblingIndex = Math.max(0, siblingIds.indexOf(msg.id));

    activeMessages.push({
      ...msg,
      siblingCount: siblingIds.length,
      siblings: siblingIds,
      siblingIndex,
    });
    currentId = msg.parentId;
  }

  activeMessages.reverse();
  return activeMessages;
}
