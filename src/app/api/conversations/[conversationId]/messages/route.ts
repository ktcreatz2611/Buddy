import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { conversations, messages, credentials, models } from '@/lib/db/schema';
import { eq, and } from 'drizzle-orm';
import { z } from 'zod';
import { chatGenerationQueue, ChatGenerationJobData } from '@/lib/worker/queues';
import { parseJson, requireAuth, requireConversationAccess } from '@/lib/api/auth-guard';
import { getActiveBranchMessages } from '@/lib/chat/message-tree';
import { checkBudget } from '@/lib/usage/budget';

const postMessageSchema = z.object({
  content: z.string().trim().min(1).max(100000),
  modelId: z.string().uuid(),
  providerId: z.string().uuid(),
});

export async function GET(req: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { conversationId } = await params;
  const access = await requireConversationAccess(conversationId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const activeMessages = await getActiveBranchMessages(conversationId, access.conversation.activeLeafId);
    return NextResponse.json({ data: activeMessages });
  } catch (error) {
    console.error('Error fetching messages:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { conversationId } = await params;
  const access = await requireConversationAccess(conversationId, authResult.userId);
  if ('response' in access) return access.response;

  const parsed = await parseJson(req, postMessageSchema);
  if ('response' in parsed) return parsed.response;

  const { content, modelId, providerId } = parsed.data;
  const workspaceId = access.workspaceId;

  try {
    const budgetCheck = await checkBudget(workspaceId);
    if (!budgetCheck.allowed) {
      return NextResponse.json({ error: budgetCheck.reason || 'Workspace budget exceeded' }, { status: 429 });
    }

    const [cred, modelInfo] = await Promise.all([
      db.query.credentials.findFirst({
        where: and(eq(credentials.workspaceId, workspaceId), eq(credentials.providerId, providerId)),
      }),
      db.query.models.findFirst({
        where: and(eq(models.id, modelId), eq(models.providerId, providerId)),
        with: { provider: true },
      }),
    ]);

    if (!cred) {
      return NextResponse.json({ error: 'Provider credential not configured for this workspace' }, { status: 400 });
    }
    if (!modelInfo || !modelInfo.provider) {
      return NextResponse.json({ error: 'Model not found for specified provider' }, { status: 400 });
    }
    if (!modelInfo.isEnabled || !modelInfo.provider.isEnabled) {
      return NextResponse.json({ error: 'Selected model or provider is disabled' }, { status: 400 });
    }

    const { userMessage, assistantMessage } = await db.transaction(async (tx) => {
      const [convRow] = await tx
        .select({ activeLeafId: conversations.activeLeafId })
        .from(conversations)
        .where(eq(conversations.id, conversationId));

      const parentId = convRow?.activeLeafId || null;

      const [uMsg] = await tx
        .insert(messages)
        .values({
          conversationId,
          role: 'user',
          content: [{ type: 'text', text: content }],
          status: 'complete',
          parentId,
        })
        .returning();

      const [aMsg] = await tx
        .insert(messages)
        .values({
          conversationId,
          role: 'assistant',
          content: [{ type: 'text', text: '' }],
          status: 'pending',
          parentId: uMsg.id,
          modelId,
          providerId,
        })
        .returning();

      await tx
        .update(conversations)
        .set({ activeLeafId: aMsg.id, updatedAt: new Date() })
        .where(eq(conversations.id, conversationId));

      return { userMessage: uMsg, assistantMessage: aMsg };
    });

    const jobData: ChatGenerationJobData = {
      messageId: assistantMessage.id,
      conversationId,
      workspaceId,
      userId: authResult.userId,
      providerId,
      providerType: modelInfo.provider.type,
      modelId,
      modelKey: modelInfo.modelId,
      credentialId: cred.id,
    };

    try {
      await chatGenerationQueue.add('generate-chat', jobData, { jobId: assistantMessage.id });
    } catch (queueErr) {
      await db
        .update(messages)
        .set({ status: 'error', error: { message: 'Failed to enqueue generation job', type: 'queue_error' } })
        .where(eq(messages.id, assistantMessage.id));
      throw queueErr;
    }

    return NextResponse.json(
      { data: { messageId: assistantMessage.id, userMessageId: userMessage.id } },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error creating chat message:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
