import { createRedisConnection } from '@/lib/redis';

/**
 * Creates a race-free Server-Sent Events ReadableStream backed by Redis pub/sub.
 * Subscribes to the channel BEFORE reading/replaying DB state so no live event is missed,
 * handles client aborts/cancels cleanly, sends periodic heartbeats, and guards stream closure.
 */
export function createRedisSseStream(options: {
  request: Request;
  channel: string;
  onSubscribed: (send: (data: unknown) => void, close: () => void) => Promise<boolean>;
  onMessage: (eventData: unknown, send: (data: unknown) => void, close: () => void) => void;
}): Response {
  const { request, channel, onSubscribed, onMessage } = options;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const subscriber = createRedisConnection();
      let closed = false;
      let heartbeat: ReturnType<typeof setInterval> | null = null;

      const cleanup = () => {
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        subscriber.removeAllListeners('message');
        subscriber.unsubscribe(channel).catch(() => {});
        subscriber.quit().catch(() => {
          subscriber.disconnect();
        });
      };

      const close = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      const send = (data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          close();
        }
      };

      const onAbort = () => close();
      request.signal.addEventListener('abort', onAbort, { once: true });

      if (request.signal.aborted) {
        close();
        return;
      }

      subscriber.on('error', (err) => {
        console.error(`[SSE:${channel}] Redis subscriber error:`, err.message);
      });

      const bufferedEvents: string[] = [];
      let replayDone = false;

      subscriber.on('message', (ch, rawMessage) => {
        if (ch !== channel || closed) return;
        if (!replayDone) {
          bufferedEvents.push(rawMessage);
          return;
        }
        try {
          const parsed = JSON.parse(rawMessage) as unknown;
          onMessage(parsed, send, close);
        } catch {
          // ignore malformed payload
        }
      });

      try {
        await subscriber.subscribe(channel);
      } catch (err) {
        console.error(`[SSE:${channel}] Subscribe failed:`, err);
        close();
        return;
      }

      if (request.signal.aborted || closed) {
        close();
        return;
      }

      try {
        const shouldStayOpen = await onSubscribed(send, close);
        if (!shouldStayOpen || closed) {
          close();
          return;
        }
      } catch (err) {
        console.error(`[SSE:${channel}] Replay failed:`, err);
        close();
        return;
      }

      replayDone = true;
      for (const raw of bufferedEvents) {
        if (closed) break;
        try {
          onMessage(JSON.parse(raw) as unknown, send, close);
        } catch {
          // ignore
        }
      }
      bufferedEvents.length = 0;

      if (!closed) {
        heartbeat = setInterval(() => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(': ping\n\n'));
          } catch {
            close();
          }
        }, 15_000);
      }
    },
    cancel() {
      // Handled via request.signal or controller error paths
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
