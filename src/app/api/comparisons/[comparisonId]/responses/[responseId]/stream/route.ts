import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { comparisonResponses } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { isValidUuid, requireAuth, requireComparisonAccess } from '@/lib/api/auth-guard';
import { createRedisSseStream } from '@/lib/api/sse';

export async function GET(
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

  const exists = access.comparison.responses.some((r) => r.id === responseId);
  if (!exists) {
    return NextResponse.json({ error: 'Response not found' }, { status: 404 });
  }

  return createRedisSseStream({
    request: req,
    channel: `comparison:response:${responseId}`,
    onSubscribed: async (send) => {
      const response = await db.query.comparisonResponses.findFirst({
        where: and(
          eq(comparisonResponses.id, responseId),
          eq(comparisonResponses.comparisonId, comparisonId),
        ),
      });
      if (!response) return false;

      if (response.content) {
        send({ type: 'replay', text: response.content });
      }

      if (response.status === 'complete' || response.status === 'error' || response.status === 'stopped') {
        send({
          type: response.status,
          message: response.error ?? undefined,
          latencyMs: response.latencyMs,
          inputTokens: response.inputTokens,
          outputTokens: response.outputTokens,
          totalTokens: response.totalTokens,
          estimatedCost: response.estimatedCost != null ? Number(response.estimatedCost) : null,
        });
        return false;
      }

      return true;
    },
    onMessage: (eventData, send, close) => {
      send(eventData);
      const evt = eventData as { type?: string };
      if (evt.type === 'complete' || evt.type === 'error' || evt.type === 'stopped') {
        close();
      }
    },
  });
}
