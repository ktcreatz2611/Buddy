import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { messages, conversations, credentials, models } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { chatGenerationQueue, ChatGenerationJobData } from '@/lib/worker/queues';
import { requireAuth, requireMessageAccess } from '@/lib/api/auth-guard';
import { checkBudget } from '@/lib/usage/budget';

export async function POST(req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { messageId } = await params;
  const access = await requireMessageAccess(messageId, authResult.userId);
  if ('response' in access) return access.response;

  const message = access.message;
  if (message.role !== 'assistant') {
    return NextResponse.json({ error: 'Only assistant messages can be regenerated' }, { status: 400 });
  }

  const workspaceId = access.workspaceId;

  try {
    const budgetCheck = await checkBudget(workspaceId);
    if (!budgetCheck.allowed) {
      return NextResponse.json({ error: budgetCheck.reason || 'Workspace budget exceeded' }, { status: 429 });
    }

    if (!message.providerId || !message.modelId) {
      return NextResponse.json({ error: 'Original model/provider missing on message' }, { status: 400 });
    }

    const [cred, modelInfo] = await Promise.all([
      db.query.credentials.findFirst({
        where: and(
          eq(credentials.workspaceId, workspaceId),
          eq(credentials.providerId, message.providerId),
        ),
      }),
      db.query.models.findFirst({
        where: eq(models.id, message.modelId),
        with: { provider: true },
      }),
    ]);

    if (!cred) {
      return NextResponse.json({ error: 'Provider credential not found for this workspace' }, { status: 400 });
    }
    if (!modelInfo || !modelInfo.provider) {
      return NextResponse.json({ error: 'Model not found' }, { status: 400 });
    }

    const newAssistantMessage = await db.transaction(async (tx) => {
      const [aMsg] = await tx
        .insert(messages)
        .values({
          conversationId: message.conversationId,
          role: 'assistant',
          content: [{ type: 'text', text: '' }],
          status: 'pending',
          parentId: message.parentId,
          modelId: message.modelId,
          providerId: message.providerId,
        })
        .returning();

      await tx
        .update(conversations)
        .set({ activeLeafId: aMsg.id, updatedAt: new Date() })
        .where(eq(conversations.id, message.conversationId));

      return aMsg;
    });

    const jobData: ChatGenerationJobData = {
      messageId: newAssistantMessage.id,
      conversationId: message.conversationId,
      workspaceId,
      userId: authResult.userId,
      providerId: message.providerId,
      providerType: modelInfo.provider.type,
      modelId: message.modelId,
      modelKey: modelInfo.modelId,
      credentialId: cred.id,
    };

    await chatGenerationQueue.add('generate-chat', jobData, { jobId: newAssistantMessage.id });

    return NextResponse.json({ data: { messageId: newAssistantMessage.id } }, { status: 201 });
  } catch (error) {
    console.error('Error regenerating message:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
