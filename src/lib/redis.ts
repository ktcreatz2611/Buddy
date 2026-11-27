import Redis, { type RedisOptions } from 'ioredis';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
const isNextBuild = process.env.NEXT_PHASE === 'phase-production-build';

const globalForRedis = globalThis as unknown as {
  redisClient?: Redis;
};

const lastErrorLoggedAt = new Map<string, number>();

function attachErrorHandler(client: Redis, label: string): Redis {
  client.on('error', (err) => {
    // Prevent unhandled 'error' event crashes when Redis temporarily disconnects
    if (process.env.NODE_ENV === 'test' || isNextBuild) return;
    const now = Date.now();
    if (now - (lastErrorLoggedAt.get(label) ?? 0) < 10_000) return;
    lastErrorLoggedAt.set(label, now);
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    const detail = (err instanceof Error && err.message) || code || 'connection error';
    console.error(`[Redis:${label}]`, detail);
  });
  return client;
}

function buildOptions(overrides: Partial<RedisOptions> = {}): RedisOptions {
  return {
    enableReadyCheck: false,
    ...(isNextBuild ? { lazyConnect: true } : {}),
    retryStrategy(times) {
      return Math.min(times * 200, 3000);
    },
    ...overrides,
  };
}

/**
 * Shared Redis connection for pub/sub publishing, caching, cancellation flags, etc.
 * Uses bounded retries per request so API routes fail fast instead of hanging if Redis is down.
 */
export const redis: Redis =
  globalForRedis.redisClient ??
  attachErrorHandler(
    new Redis(
      redisUrl,
      buildOptions({
        maxRetriesPerRequest: 3,
      }),
    ),
    'shared',
  );

if (process.env.NODE_ENV !== 'production') {
  globalForRedis.redisClient = redis;
}

/**
 * Create a dedicated Redis connection for BullMQ Workers/Queues.
 * BullMQ requires `maxRetriesPerRequest: null`.
 */
export function createBullMQConnection(): Redis {
  return attachErrorHandler(
    new Redis(
      redisUrl,
      buildOptions({
        maxRetriesPerRequest: null,
      }),
    ),
    'bullmq',
  );
}

/**
 * Create a dedicated Redis connection (used for SSE pub/sub subscribers).
 */
export function createRedisConnection(): Redis {
  return attachErrorHandler(
    new Redis(
      redisUrl,
      buildOptions({
        maxRetriesPerRequest: null,
      }),
    ),
    'pubsub',
  );
}
