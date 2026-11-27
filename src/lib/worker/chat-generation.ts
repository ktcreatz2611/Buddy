import { Job, UnrecoverableError } from 'bullmq';
import { db } from '@/lib/db';
import {
  messages,
  conversations,
  credentials,
  providers,
  models,
  type MessageContentBlock,
} from '@/lib/db/schema';
import {
  resolveProviderAdapter,
  estimateCostForModel,
  type NormalizedMessage,
  type ProviderError,
  type TokenUsage,
  type ToolDefinition,
} from '@/lib/providers';
import '@/lib/providers';
import { findFallbackCandidate, insertFailoverNotice, shouldTriggerFailover } from '@/lib/providers/failover';
import { ChatGenerationJobData } from './queues';
import { redis } from '@/lib/redis';
import { eq } from 'drizzle-orm';
import { decryptApiKey } from '@/lib/security/encryption';
import { assembleContext } from '@/lib/memory/context-assembler';
import { extractMemories } from '@/lib/memory/extractor';
import { recordUsage } from '@/lib/usage/budget';
import { logAuditEvent } from '@/lib/usage/audit-logger';
import { executeTool } from '@/lib/tools/executor';
import { toolRegistry } from '@/lib/tools/registry';
import '@/lib/tools/implementations';

const FLUSH_INTERVAL_MS = 400;
const CANCEL_POLL_INTERVAL_MS = 250;

function getLastUserPromptText(assistantMsgParentId: string | null, allMessages: Array<{ id: string; role: string; content: MessageContentBlock[] }>): string {
  if (!assistantMsgParentId) return '';
  const parent = allMessages.find((m) => m.id === assistantMsgParentId);
  if (!parent || !Array.isArray(parent.content)) return '';
  return parent.content
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('\n');
}

export async function processChatGeneration(job: Job<ChatGenerationJobData>): Promise<void> {
  const { messageId, conversationId, workspaceId, userId, providerId, modelId, modelKey, credentialId } = job.data;

  const channelKey = `stream:message:${messageId}`;
  const cancelKey = `cancel:message:${messageId}`;
  const startTime = Date.now();

  let accumulatedText = '';
  let lastFlushTime = Date.now();
  let activeProviderId = providerId;
  let activeModelId = modelId;
  let activeModelKey = modelKey;

  const publishEvent = async (payload: Record<string, unknown>) => {
    try {
      await redis.publish(channelKey, JSON.stringify(payload));
    } catch (err) {
      console.error('[ChatWorker] Redis publish failed:', err);
    }
  };

  const abortController = new AbortController();
  const cancelTimer = setInterval(async () => {
    try {
      if (await redis.get(cancelKey)) {
        abortController.abort();
      }
    } catch {
      // ignore poll transient error
    }
  }, CANCEL_POLL_INTERVAL_MS);

  try {
    // 1. Fetch message, conversation, provider, model, credential
    const assistantMsg = await db.query.messages.findFirst({
      where: eq(messages.id, messageId),
    });
    if (!assistantMsg) {
      throw new UnrecoverableError('Target assistant message not found');
    }

    const conversation = await db.query.conversations.findFirst({
      where: eq(conversations.id, conversationId),
      with: { project: true },
    });
    if (!conversation) {
      throw new UnrecoverableError('Conversation not found');
    }

    const effectiveWorkspaceId = workspaceId || conversation.project.workspaceId;

    await db
      .update(messages)
      .set({ status: 'streaming', updatedAt: new Date() })
      .where(eq(messages.id, messageId));

    const [cred, providerRow, modelRow, allConvMessages] = await Promise.all([
      db.query.credentials.findFirst({ where: eq(credentials.id, credentialId) }),
      db.query.providers.findFirst({ where: eq(providers.id, providerId) }),
      db.query.models.findFirst({ where: eq(models.id, modelId) }),
      db.query.messages.findMany({ where: eq(messages.conversationId, conversationId) }),
    ]);

    if (!cred) throw new UnrecoverableError('Provider credential not found');
    if (!providerRow) throw new UnrecoverableError('Provider configuration not found');

    const apiKey = decryptApiKey(cred.encryptedApiKey);
    const resolvedModelKey = modelRow?.modelId || modelKey;
    activeModelKey = resolvedModelKey;

    let adapter = resolveProviderAdapter(providerRow);
    const capabilities = await adapter.getCapabilities(resolvedModelKey);

    // 2. Build prefix-stable context from the parent of this assistant turn (not activeLeafId)
    const userMsg = allConvMessages.find((m) => m.id === assistantMsg.parentId);
    const userPromptText = getLastUserPromptText(assistantMsg.parentId, allConvMessages);
    const contextLeafId = userMsg?.parentId ?? null;

    const assembled = await assembleContext({
      conversationId,
      userId,
      projectId: conversation.projectId,
      workspaceId: effectiveWorkspaceId,
      userMessage: userPromptText,
      modelMaxTokens: modelRow?.maxContextTokens ?? capabilities.maxContextTokens,
      maxOutputTokens: modelRow?.maxOutputTokens ?? capabilities.maxOutputTokens,
      systemPromptTemplate: conversation.project.systemPrompt || undefined,
      leafId: contextLeafId,
      includeUserMessage: false,
    });

    // Include the user turn (preserving image/attachment blocks if present)
    const contextMessages: NormalizedMessage[] = [...assembled.messages];
    if (userMsg) {
      contextMessages.push({
        role: 'user',
        content: (Array.isArray(userMsg.content) ? userMsg.content : [{ type: 'text', text: userPromptText }]) as NormalizedMessage['content'],
      });
    }

    // 3. Expose safe non-execute workspace tools if model supports toolCalling
    const tools: ToolDefinition[] | undefined = capabilities.toolCalling
      ? toolRegistry
          .getForRole('user', ['calculator', 'web_search', 'url_retrieve', 'file_search'])
          .map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.inputSchema,
            execute: async (args, opts) => {
              const res = await executeTool(t.name, args, {
                userId,
                workspaceId: effectiveWorkspaceId,
                projectId: conversation.projectId,
                messageId,
                remainingBudget: { turns: 5, tokens: 10000, wallClockMs: 15000 },
                timeout: 10000,
                callerRole: 'user',
                allowedTools: ['calculator', 'web_search', 'url_retrieve', 'file_search'],
                abortSignal: opts?.abortSignal,
              });
              if (!res.success) {
                throw new Error(res.error || 'Tool failed');
              }
              return res.data;
            },
          }))
      : undefined;

    let tokenUsage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    let activeModelDb = modelRow;

    const runStreamPass = async (
      passAdapter: typeof adapter,
      passModelKey: string,
      passApiKey: string,
      passMessages: NormalizedMessage[],
    ): Promise<{ error?: ProviderError }> => {
      const stream = passAdapter.chatStream(
        {
          model: passModelKey,
          messages: passMessages,
          tools,
          maxSteps: 4,
          signal: abortController.signal,
        },
        passApiKey,
      );

      for await (const event of stream) {
        if (abortController.signal.aborted || (await redis.get(cancelKey))) {
          abortController.abort();
          return {};
        }

        if (event.type === 'text-delta') {
          accumulatedText += event.textDelta;
          await publishEvent({ type: 'text-delta', textDelta: event.textDelta });

          if (Date.now() - lastFlushTime >= FLUSH_INTERVAL_MS) {
            await db
              .update(messages)
              .set({
                content: [{ type: 'text', text: accumulatedText }],
                updatedAt: new Date(),
              })
              .where(eq(messages.id, messageId));
            lastFlushTime = Date.now();
          }
        } else if (event.type === 'finish') {
          tokenUsage = event.usage;
        } else if (event.type === 'error') {
          return { error: event.error };
        }
      }
      return {};
    };

    let passResult = await runStreamPass(adapter, resolvedModelKey, apiKey, contextMessages);

    // 4. Automatic mid-task failover if primary model failed with an eligible error
    if (passResult.error && shouldTriggerFailover(passResult.error) && !abortController.signal.aborted) {
      const fallback = await findFallbackCandidate({
        workspaceId: effectiveWorkspaceId,
        excludeProviderId: activeProviderId,
        excludeModelId: activeModelId,
      });

      if (fallback) {
        await insertFailoverNotice({
          conversationId,
          parentId: userMsg?.id ?? assistantMsg.parentId,
          fromModelKey: activeModelKey,
          toModelKey: fallback.modelKey,
          reason: passResult.error.type,
        });

        adapter = resolveProviderAdapter({
          type: fallback.providerType,
          name: fallback.providerName,
          baseUrl: fallback.baseUrl,
        });
        activeProviderId = fallback.providerId;
        activeModelId = fallback.modelId;
        activeModelKey = fallback.modelKey;
        activeModelDb = {
          ...(modelRow ?? ({} as NonNullable<typeof modelRow>)),
          id: fallback.modelId,
          providerId: fallback.providerId,
          modelId: fallback.modelKey,
          name: fallback.modelName,
          inputPricePerMToken: fallback.inputPricePerMToken,
          outputPricePerMToken: fallback.outputPricePerMToken,
          maxContextTokens: fallback.maxContextTokens,
          maxOutputTokens: fallback.maxOutputTokens,
        };

        await publishEvent({
          type: 'failover',
          fromModel: resolvedModelKey,
          toModel: fallback.modelKey,
          reason: passResult.error.type,
        });

        const fallbackContext = await assembleContext({
          conversationId,
          userId,
          projectId: conversation.projectId,
          workspaceId: effectiveWorkspaceId,
          userMessage: userPromptText,
          modelMaxTokens: fallback.maxContextTokens,
          maxOutputTokens: fallback.maxOutputTokens,
          systemPromptTemplate: conversation.project.systemPrompt || undefined,
          leafId: contextLeafId,
          includeUserMessage: false,
        });

        const fallbackMessages: NormalizedMessage[] = [
          ...fallbackContext.messages,
          ...(userMsg
            ? [{ role: 'user' as const, content: userMsg.content as NormalizedMessage['content'] }]
            : []),
        ];
        if (accumulatedText) {
          fallbackMessages.push({
            role: 'assistant',
            content: [{ type: 'text', text: accumulatedText }],
          });
        }

        passResult = await runStreamPass(adapter, fallback.modelKey, fallback.apiKey, fallbackMessages);
      }
    }

    // 5. Handle explicit stop/abort cleanly
    if (abortController.signal.aborted || (await redis.get(cancelKey))) {
      const latencyMs = Date.now() - startTime;
      await db
        .update(messages)
        .set({
          status: 'stopped',
          content: [{ type: 'text', text: accumulatedText }],
          latencyMs,
          updatedAt: new Date(),
        })
        .where(eq(messages.id, messageId));

      await publishEvent({ type: 'stopped', latencyMs });
      return;
    }

    if (passResult.error) {
      const errObj = Object.assign(new Error(passResult.error.message), {
        providerErrorType: passResult.error.type,
        retryable: passResult.error.retryable,
      });
      if (!passResult.error.retryable) {
        throw new UnrecoverableError(passResult.error.message);
      }
      throw errObj;
    }

    // 6. Final flush, usage recording, title auto-generation, and completion event
    const latencyMs = Date.now() - startTime;
    const costEstimate = estimateCostForModel(tokenUsage, adapter, activeModelKey, activeModelDb);
    const totalCost = costEstimate?.totalCost ?? 0;

    await db
      .update(messages)
      .set({
        status: 'complete',
        content: [{ type: 'text', text: accumulatedText }],
        providerId: activeProviderId,
        modelId: activeModelId,
        tokenUsage: {
          promptTokens: tokenUsage.inputTokens,
          completionTokens: tokenUsage.outputTokens,
          totalTokens: tokenUsage.totalTokens,
        },
        costEstimate: totalCost.toFixed(6),
        latencyMs,
        updatedAt: new Date(),
      })
      .where(eq(messages.id, messageId));

    // Auto-title new conversations from the first user prompt
    if ((!conversation.title || conversation.title === 'New Conversation') && userPromptText.trim()) {
      const generatedTitle = userPromptText.trim().replace(/\s+/g, ' ').slice(0, 60);
      await db
        .update(conversations)
        .set({ title: generatedTitle, updatedAt: new Date() })
        .where(eq(conversations.id, conversationId));
    }

    if (userId) {
      await recordUsage({
        workspaceId: effectiveWorkspaceId,
        userId,
        providerId: activeProviderId,
        modelId: activeModelId,
        messageId,
        operation: 'chat',
        inputTokens: tokenUsage.inputTokens,
        outputTokens: tokenUsage.outputTokens,
        totalTokens: tokenUsage.totalTokens,
        costEstimate: totalCost,
      });
    }

    if (activeProviderId !== providerId) {
      await logAuditEvent({
        action: 'chat.failover',
        userId,
        workspaceId: effectiveWorkspaceId,
        resourceType: 'message',
        resourceId: messageId,
        metadata: { fromProviderId: providerId, toProviderId: activeProviderId, toModelKey: activeModelKey },
      });
    }

    await extractMemories(accumulatedText, conversationId, conversation.projectId);

    await publishEvent({
      type: 'complete',
      usage: {
        promptTokens: tokenUsage.inputTokens,
        completionTokens: tokenUsage.outputTokens,
        totalTokens: tokenUsage.totalTokens,
        cost: totalCost,
      },
      latencyMs,
    });
  } catch (error: unknown) {
    const errMsg = error instanceof Error ? error.message : 'Generation failed';
    const errType =
      (error as { providerErrorType?: string })?.providerErrorType ?? 'unknown';
    const maxAttempts = job.opts?.attempts ?? 1;
    const isUnrecoverable = error instanceof UnrecoverableError;
    const isFinalAttempt = isUnrecoverable || job.attemptsMade + 1 >= maxAttempts;

    if (isFinalAttempt) {
      await db
        .update(messages)
        .set({
          status: 'error',
          content: [{ type: 'text', text: accumulatedText }],
          error: { message: errMsg, type: errType },
          latencyMs: Date.now() - startTime,
          updatedAt: new Date(),
        })
        .where(eq(messages.id, messageId));

      await publishEvent({
        type: 'error',
        error: { message: errMsg, type: errType },
      });
    }

    throw error;
  } finally {
    clearInterval(cancelTimer);
    await redis.del(cancelKey).catch(() => {});
  }
}
