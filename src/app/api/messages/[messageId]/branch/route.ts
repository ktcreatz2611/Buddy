import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { messages, conversations } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseJson, requireAuth, requireMessageAccess } from '@/lib/api/auth-guard';
import { getActiveBranchMessages } from '@/lib/chat/message-tree';

const branchSchema = z.object({
  targetMessageId: z.string().uuid(),
});

export async function POST(req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { messageId } = await params;
  const access = await requireMessageAccess(messageId, authResult.userId);
  if ('response' in access) return access.response;

  const parsed = await parseJson(req, branchSchema);
  if ('response' in parsed) return parsed.response;

  const { targetMessageId } = parsed.data;
  const currentMsg = access.message;

  try {
    const targetMsg = await db.query.messages.findFirst({
      where: eq(messages.id, targetMessageId),
    });

    if (
      !targetMsg ||
      targetMsg.parentId !== currentMsg.parentId ||
      targetMsg.conversationId !== currentMsg.conversationId
    ) {
      return NextResponse.json({ error: 'Invalid target sibling message' }, { status: 400 });
    }

    const allMessages = await db.query.messages.findMany({
      where: eq(messages.conversationId, currentMsg.conversationId),
    });

    const childrenMap = new Map<string, typeof allMessages>();
    for (const m of allMessages) {
      if (m.parentId) {
        const list = childrenMap.get(m.parentId) ?? [];
        list.push(m);
        childrenMap.set(m.parentId, list);
      }
    }

    let leafId = targetMessageId;
    const visited = new Set<string>();
    while (childrenMap.has(leafId) && !visited.has(leafId)) {
      visited.add(leafId);
      const children = childrenMap.get(leafId)!;
      if (children.length === 0) break;
      children.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      leafId = children[0].id;
    }

    await db
      .update(conversations)
      .set({ activeLeafId: leafId, updatedAt: new Date() })
      .where(eq(conversations.id, currentMsg.conversationId));

    const activeMessages = await getActiveBranchMessages(currentMsg.conversationId, leafId);
    return NextResponse.json({ data: activeMessages });
  } catch (error) {
    console.error('Error switching branch:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
