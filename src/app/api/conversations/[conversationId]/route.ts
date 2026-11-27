import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { conversations } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseJson, requireAuth, requireConversationAccess } from '@/lib/api/auth-guard';
import { getActiveBranchMessages } from '@/lib/chat/message-tree';

const patchConversationSchema = z.object({
  title: z.string().trim().min(1).max(200),
});

export async function GET(req: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { conversationId } = await params;
  const access = await requireConversationAccess(conversationId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const activeMessages = await getActiveBranchMessages(conversationId, access.conversation.activeLeafId);
    return NextResponse.json({
      data: {
        ...access.conversation,
        messages: activeMessages,
      },
    });
  } catch (error) {
    console.error('Error fetching conversation:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { conversationId } = await params;
  const access = await requireConversationAccess(conversationId, authResult.userId);
  if ('response' in access) return access.response;

  const parsed = await parseJson(req, patchConversationSchema);
  if ('response' in parsed) return parsed.response;

  try {
    const [updated] = await db
      .update(conversations)
      .set({ title: parsed.data.title, updatedAt: new Date() })
      .where(eq(conversations.id, conversationId))
      .returning();

    return NextResponse.json({ data: updated });
  } catch (error) {
    console.error('Error updating conversation:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { conversationId } = await params;
  const access = await requireConversationAccess(conversationId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    await db.delete(conversations).where(eq(conversations.id, conversationId));
    return NextResponse.json({ data: { success: true } });
  } catch (error) {
    console.error('Error deleting conversation:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
