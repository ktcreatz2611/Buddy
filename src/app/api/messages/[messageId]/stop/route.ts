import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { messages } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { redis } from '@/lib/redis';
import { chatGenerationQueue } from '@/lib/worker/queues';
import { requireAuth, requireMessageAccess } from '@/lib/api/auth-guard';

export async function POST(req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { messageId } = await params;
  const access = await requireMessageAccess(messageId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    await redis.set(`cancel:message:${messageId}`, '1', 'EX', 3600);

    // If job hasn't started yet, remove it from queue and mark stopped immediately
    const job = await chatGenerationQueue.getJob(messageId);
    if (job) {
      const state = await job.getState();
      if (state === 'waiting' || state === 'delayed' || state === 'prioritized') {
        await job.remove().catch(() => {});
        await db
          .update(messages)
          .set({ status: 'stopped', updatedAt: new Date() })
          .where(eq(messages.id, messageId));
        await redis.publish(`stream:message:${messageId}`, JSON.stringify({ type: 'stopped' })).catch(() => {});
      }
    } else if (access.message.status === 'pending') {
      await db
        .update(messages)
        .set({ status: 'stopped', updatedAt: new Date() })
        .where(eq(messages.id, messageId));
      await redis.publish(`stream:message:${messageId}`, JSON.stringify({ type: 'stopped' })).catch(() => {});
    }

    return NextResponse.json({ data: { success: true } });
  } catch (error) {
    console.error('Error stopping message generation:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
