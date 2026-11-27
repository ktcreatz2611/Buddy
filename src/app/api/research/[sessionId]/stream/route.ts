import { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { researchSessions } from '@/lib/db/schema/research';
import { eq } from 'drizzle-orm';
import { requireAuth, requireResearchAccess } from '@/lib/api/auth-guard';
import { createRedisSseStream } from '@/lib/api/sse';

const TERMINAL_STATUSES = new Set(['complete', 'cancelled', 'error']);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const authRes = await requireAuth();
  if ('response' in authRes) return authRes.response;

  const { sessionId } = await params;
  const access = await requireResearchAccess(sessionId, authRes.userId);
  if ('response' in access) return access.response;

  return createRedisSseStream({
    request: req,
    channel: `research:progress:${sessionId}`,
    onSubscribed: async (send) => {
      const current = await db.query.researchSessions.findFirst({
        where: eq(researchSessions.id, sessionId),
      });
      if (!current) {
        send({ type: 'error', error: 'Research session not found' });
        return false;
      }

      send({
        type: 'status',
        status: current.status,
        turnCount: current.turnCount ?? 0,
        totalTokensUsed: current.totalTokensUsed ?? 0,
        totalCostEstimate: current.totalCostEstimate ?? '0',
      });

      if (TERMINAL_STATUSES.has(current.status)) {
        send({ type: 'done', status: current.status });
        return false;
      }

      return true;
    },
    onMessage: (eventData, send, close) => {
      send(eventData);
      if (eventData && typeof eventData === 'object') {
        const evt = eventData as { type?: string; status?: string };
        if (evt.type === 'done' || (evt.status && TERMINAL_STATUSES.has(evt.status))) {
          close();
        }
      }
    },
  });
}
