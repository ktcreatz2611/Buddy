import { Worker, Job } from 'bullmq';
import { createBullMQConnection, redis } from '@/lib/redis';
import { runOrchestrator } from '@/lib/research/orchestrator';
import { db } from '@/lib/db';
import { researchSessions } from '@/lib/db/schema/research';
import { eq } from 'drizzle-orm';
import { ResearchJobData } from './queues';

export async function processResearchJob(job: Job<ResearchJobData>): Promise<void> {
  const { sessionId } = job.data;
  try {
    await runOrchestrator(sessionId);
  } catch (error) {
    console.error(`[ResearchWorker] Job failed for session ${sessionId}:`, error);
    await db
      .update(researchSessions)
      .set({ status: 'error', completedAt: new Date(), updatedAt: new Date() })
      .where(eq(researchSessions.id, sessionId));
    await redis
      .publish(
        `research:progress:${sessionId}`,
        JSON.stringify({
          type: 'status',
          status: 'error',
          error: error instanceof Error ? error.message : 'Research failed',
        }),
      )
      .catch(() => {});
    throw error;
  }
}

export function createResearchWorker(): Worker<ResearchJobData> {
  return new Worker<ResearchJobData>('research', processResearchJob, {
    connection: createBullMQConnection(),
    concurrency: 2,
  });
}
