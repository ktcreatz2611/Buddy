import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { messages, conversations, credentials, models } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { chatGenerationQueue, ChatGenerationJobData } from '@/lib/worker/queues';
import { parseJson, requireAuth, requireMessageAccess } from '@/lib/api/auth-guard';
import { checkBudget } from '@/lib/usage/budget';

const editMessageSchema = z.object({
  content: z.string().trim().min(1).max(100000),
  modelId: z.string().uuid().optional(),
  providerId: z.string().uuid().optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { messageId } = await params;
  const access = await requireMessageAccess(messageId, authResult.userId);
  if ('response' in access) return access.response;

  const message = access.message;
  if (message.role !== 'user') {
    return NextResponse.json({ error: 'Only user messages can be edited' }, { status: 400 });
  }

  const parsed = await parseJson(req, editMessageSchema);
  if ('response' in parsed) return parsed.response;

  const workspaceId = access.workspaceId;

  try {
    const budgetCheck = await checkBudget(workspaceId);
    if (!budgetCheck.allowed) {
      return NextResponse.json({ error: budgetCheck.reason || 'Workspace budget exceeded' }, { status: 429 });
    }

    const originalChildren = await db.query.messages.findMany({
      where: eq(messages.parentId, message.id),
    });
    const referenceChild = originalChildren.find((m) => m.role === 'assistant');

    const targetModelId = parsed.data.modelId ?? referenceChild?.modelId ?? null;
    const targetProviderId = parsed.data.providerId ?? referenceChild?.providerId ?? null;

    if (!targetModelId || !targetProviderId) {
      return NextResponse.json({ error: 'Model and provider could not be resolved for edit' }, { status: 400 });
    }

    const [cred, modelInfo] = await Promise.all([
      db.query.credentials.findFirst({
        where: and(eq(credentials.workspaceId, workspaceId), eq(credentials.providerId, targetProviderId)),
      }),
      db.query.models.findFirst({
        where: and(eq(models.id, targetModelId), eq(models.providerId, targetProviderId)),
        with: { provider: true },
      }),
    ]);

    if (!cred) {
      return NextResponse.json({ error: 'Provider credential not configured for this workspace' }, { status: 400 });
    }
    if (!modelInfo || !modelInfo.provider) {
      return NextResponse.json({ error: 'Model not found' }, { status: 400 });
    }

    const { newUserMessage, newAssistantMessage } = await db.transaction(async (tx) => {
      const [uMsg] = await tx
        .insert(messages)
        .values({
          conversationId: message.conversationId,
          role: 'user',
          content: [{ type: 'text', text: parsed.data.content }],
          status: 'complete',
          parentId: message.parentId,
        })
        .returning();

      const [aMsg] = await tx
        .insert(messages)
        .values({
          conversationId: message.conversationId,
          role: 'assistant',
          content: [{ type: 'text', text: '' }],
          status: 'pending',
          parentId: uMsg.id,
          modelId: targetModelId,
          providerId: targetProviderId,
        })
        .returning();

      await tx
        .update(conversations)
        .set({ activeLeafId: aMsg.id, updatedAt: new Date() })
        .where(eq(conversations.id, message.conversationId));

      return { newUserMessage: uMsg, newAssistantMessage: aMsg };
    });

    const jobData: ChatGenerationJobData = {
      messageId: newAssistantMessage.id,
      conversationId: message.conversationId,
      workspaceId,
      userId: authResult.userId,
      providerId: targetProviderId,
      providerType: modelInfo.provider.type,
      modelId: targetModelId,
      modelKey: modelInfo.modelId,
      credentialId: cred.id,
    };

    await chatGenerationQueue.add('generate-chat', jobData, { jobId: newAssistantMessage.id });

    return NextResponse.json(
      {
        data: {
          messageId: newAssistantMessage.id,
          userMessageId: newUserMessage.id,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error editing message:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
