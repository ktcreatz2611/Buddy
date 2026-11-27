import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { comparisonResponses } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { redis } from '@/lib/redis';
import { comparisonQueue } from '@/lib/worker/queues';
import { isValidUuid, requireAuth, requireComparisonAccess } from '@/lib/api/auth-guard';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ comparisonId: string; responseId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { comparisonId, responseId } = await params;
  if (!isValidUuid(responseId)) {
    return NextResponse.json({ error: 'Invalid responseId' }, { status: 400 });
  }

  const access = await requireComparisonAccess(comparisonId, authResult.userId);
  if ('response' in access) return access.response;

  const resp = access.comparison.responses.find((r) => r.id === responseId);
  if (!resp) {
    return NextResponse.json({ error: 'Response not found' }, { status: 404 });
  }

  try {
    await redis.setex(`cancel:comparison:response:${responseId}`, 3600, '1');

    const job = await comparisonQueue.getJob(responseId);
    if (job) {
      const state = await job.getState();
      if (state === 'waiting' || state === 'delayed' || state === 'prioritized') {
        await job.remove().catch(() => {});
        await db
          .update(comparisonResponses)
          .set({ status: 'stopped', completedAt: new Date() })
          .where(eq(comparisonResponses.id, responseId));
        await redis
          .publish(`comparison:response:${responseId}`, JSON.stringify({ type: 'stopped' }))
          .catch(() => {});
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error stopping comparison response:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
