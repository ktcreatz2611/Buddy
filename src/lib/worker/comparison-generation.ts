import { Worker, Job, UnrecoverableError } from 'bullmq';
import { createBullMQConnection, redis } from '@/lib/redis';
import { ComparisonJobData } from './queues';
import { db } from '@/lib/db';
import { comparisons, comparisonResponses, credentials, models, providers } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { resolveProviderAdapter, estimateCostForModel } from '@/lib/providers';
import '@/lib/providers';
import { decryptApiKey } from '@/lib/security/encryption';
import { recordUsage } from '@/lib/usage/budget';

const FLUSH_INTERVAL_MS = 400;
const CANCEL_POLL_INTERVAL_MS = 250;

export async function processComparisonGeneration(job: Job<ComparisonJobData>): Promise<void> {
  const {
    comparisonResponseId,
    comparisonId,
    workspaceId,
    userId,
    providerId,
    modelId,
    modelKey,
    credentialId,
    prompt,
  } = job.data;

  const channel = `comparison:response:${comparisonResponseId}`;
  const cancelKey = `cancel:comparison:response:${comparisonResponseId}`;
  const startTime = Date.now();

  let fullContent = '';
  let lastFlush = Date.now();

  const publish = async (payload: Record<string, unknown>) => {
    try {
      await redis.publish(channel, JSON.stringify(payload));
    } catch (err) {
      console.error('[ComparisonWorker] Redis publish error:', err);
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
    await db
      .update(comparisonResponses)
      .set({ status: 'streaming', startedAt: new Date(), error: null })
      .where(eq(comparisonResponses.id, comparisonResponseId));

    const [cred, modelRow] = await Promise.all([
      db.query.credentials.findFirst({ where: eq(credentials.id, credentialId) }),
      modelId ? db.query.models.findFirst({ where: eq(models.id, modelId), with: { provider: true } }) : Promise.resolve(null),
    ]);

    if (!cred) {
      throw new UnrecoverableError('Provider credential not found');
    }

    const providerRow =
      modelRow?.provider ??
      (await db.query.providers.findFirst({ where: eq(providers.id, cred.providerId) }));

    const adapter = providerRow
      ? resolveProviderAdapter(providerRow)
      : resolveProviderAdapter({ type: providerId });

    const apiKey = decryptApiKey(cred.encryptedApiKey);

    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;

    const stream = adapter.chatStream(
      {
        model: modelKey,
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        signal: abortController.signal,
      },
      apiKey,
    );

    for await (const chunk of stream) {
      if (abortController.signal.aborted || (await redis.get(cancelKey))) {
        abortController.abort();
        break;
      }

      if (chunk.type === 'text-delta') {
        fullContent += chunk.textDelta;
        await publish({ type: 'delta', text: chunk.textDelta });

        if (Date.now() - lastFlush >= FLUSH_INTERVAL_MS) {
          await db
            .update(comparisonResponses)
            .set({ content: fullContent })
            .where(eq(comparisonResponses.id, comparisonResponseId));
          lastFlush = Date.now();
        }
      } else if (chunk.type === 'finish') {
        inputTokens = chunk.usage.inputTokens;
        outputTokens = chunk.usage.outputTokens;
        totalTokens = chunk.usage.totalTokens;
      } else if (chunk.type === 'error') {
        const err = new Error(chunk.error.message);
        if (!chunk.error.retryable) {
          throw new UnrecoverableError(chunk.error.message);
        }
        throw err;
      }
    }

    if (abortController.signal.aborted || (await redis.get(cancelKey))) {
      const latencyMs = Date.now() - startTime;
      await db
        .update(comparisonResponses)
        .set({
          status: 'stopped',
          content: fullContent,
          completedAt: new Date(),
          latencyMs,
        })
        .where(eq(comparisonResponses.id, comparisonResponseId));

      await publish({ type: 'stopped', latencyMs });
      return;
    }

    const latencyMs = Date.now() - startTime;
    const cost = estimateCostForModel(
      { inputTokens, outputTokens, totalTokens },
      adapter,
      modelKey,
      modelRow,
    );

    // Persist DB completion BEFORE publishing terminal SSE event
    await db
      .update(comparisonResponses)
      .set({
        status: 'complete',
        content: fullContent,
        completedAt: new Date(),
        latencyMs,
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCost: cost ? cost.totalCost.toFixed(6) : null,
      })
      .where(eq(comparisonResponses.id, comparisonResponseId));

    if (workspaceId && userId && providerRow && modelRow) {
      await recordUsage({
        workspaceId,
        userId,
        providerId: providerRow.id,
        modelId: modelRow.id,
        operation: 'comparison',
        inputTokens,
        outputTokens,
        totalTokens,
        costEstimate: cost?.totalCost ?? 0,
      });
    }

    await publish({
      type: 'complete',
      latencyMs,
      inputTokens,
      outputTokens,
      totalTokens,
      estimatedCost: cost?.totalCost ?? 0,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const maxAttempts = job.opts?.attempts ?? 1;
    const isFinalAttempt = error instanceof UnrecoverableError || job.attemptsMade + 1 >= maxAttempts;

    if (isFinalAttempt) {
      await db
        .update(comparisonResponses)
        .set({
          status: 'error',
          content: fullContent,
          error: message,
          completedAt: new Date(),
          latencyMs: Date.now() - startTime,
        })
        .where(eq(comparisonResponses.id, comparisonResponseId));

      await publish({ type: 'error', message });
    }

    throw error;
  } finally {
    clearInterval(cancelTimer);
    await redis.del(cancelKey).catch(() => {});

    const allResponses = await db.query.comparisonResponses.findMany({
      where: eq(comparisonResponses.comparisonId, comparisonId),
    });
    const allDone =
      allResponses.length > 0 &&
      allResponses.every((r) => r.status !== 'pending' && r.status !== 'streaming');
    if (allDone) {
      await db
        .update(comparisons)
        .set({ status: 'complete', updatedAt: new Date() })
        .where(eq(comparisons.id, comparisonId));
    }
  }
}

export function createComparisonWorker(): Worker<ComparisonJobData> {
  return new Worker<ComparisonJobData>('comparison-generation', processComparisonGeneration, {
    connection: createBullMQConnection(),
    concurrency: 8,
  });
}
