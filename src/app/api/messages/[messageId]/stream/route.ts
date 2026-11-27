import { db } from '@/lib/db';
import { messages } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { requireAuth, requireMessageAccess } from '@/lib/api/auth-guard';
import { createRedisSseStream } from '@/lib/api/sse';

export async function GET(req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { messageId } = await params;
  const access = await requireMessageAccess(messageId, authResult.userId);
  if ('response' in access) return access.response;

  return createRedisSseStream({
    request: req,
    channel: `stream:message:${messageId}`,
    onSubscribed: async (send) => {
      const latest = await db.query.messages.findFirst({
        where: eq(messages.id, messageId),
      });
      if (!latest) return false;

      const textContent = Array.isArray(latest.content)
        ? latest.content
            .filter((b) => b.type === 'text' && typeof b.text === 'string')
            .map((b) => b.text as string)
            .join('\n')
        : '';

      if (textContent) {
        send({ type: 'replay', text: textContent });
      }

      if (latest.status === 'complete') {
        send({
          type: 'complete',
          usage: latest.tokenUsage ?? undefined,
          cost: latest.costEstimate ? Number(latest.costEstimate) : undefined,
          latencyMs: latest.latencyMs ?? undefined,
        });
        return false;
      }

      if (latest.status === 'stopped') {
        send({ type: 'stopped' });
        return false;
      }

      if (latest.status === 'error') {
        const err = (latest.error as { message?: string; type?: string } | null) ?? {};
        send({
          type: 'error',
          error: { message: err.message || 'Generation failed', type: err.type || 'unknown' },
        });
        return false;
      }

      return true;
    },
    onMessage: (eventData, send, close) => {
      send(eventData);
      const evt = eventData as { type?: string; status?: string };
      if (
        evt.type === 'complete' ||
        evt.type === 'stopped' ||
        evt.type === 'error' ||
        (evt.type === 'status' && ['complete', 'error', 'stopped'].includes(evt.status ?? ''))
      ) {
        close();
      }
    },
  });
}
