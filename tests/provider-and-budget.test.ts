import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  sanitizeTokenCount,
  normalizeUsage,
  calculateCostFromRates,
  toCoreMessages,
  mapProviderError,
} from '@/lib/providers/adapters/base';
import { shouldTriggerFailover } from '@/lib/providers/failover';

const { mockRedisGet, mockDbSelectWhere } = vi.hoisted(() => ({
  mockRedisGet: vi.fn(),
  mockDbSelectWhere: vi.fn(),
}));

vi.mock('@/lib/redis', () => ({
  redis: { get: mockRedisGet, set: vi.fn() },
  createBullMQConnection: vi.fn(),
  createRedisConnection: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          execute: mockDbSelectWhere,
        }),
      }),
    }),
  },
}));

import { checkBudget, getPeriodStartUtc } from '@/lib/usage/budget';

describe('Provider normalization, errors & failover', () => {
  it('handles NaN and missing token counts without producing NaN', () => {
    expect(sanitizeTokenCount(Number.NaN)).toBe(0);
    expect(sanitizeTokenCount(-5)).toBe(0);
    expect(normalizeUsage({ promptTokens: Number.NaN, completionTokens: 12 })).toEqual({
      inputTokens: 0,
      outputTokens: 12,
      totalTokens: 12,
    });
  });

  it('computes USD cost accurately from per-MTok rates', () => {
    const cost = calculateCostFromRates(
      { inputTokens: 1_000_000, outputTokens: 500_000, totalTokens: 1_500_000 },
      2.5,
      10,
    );
    expect(cost.inputCost).toBeCloseTo(2.5);
    expect(cost.outputCost).toBeCloseTo(5.0);
    expect(cost.totalCost).toBeCloseTo(7.5);
  });

  it('converts multimodal user content and consolidates system prompts', () => {
    const { system, messages } = toCoreMessages(
      [
        { role: 'system', content: [{ type: 'text', text: 'Rule 1' }] },
        { role: 'system', content: [{ type: 'text', text: 'Rule 2' }] },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Describe' },
            { type: 'image', url: 'https://example.com/a.png' },
          ],
        },
      ],
      { consolidateSystem: true, supportImages: true },
    );

    expect(system).toBe('Rule 1\n\nRule 2');
    expect(messages).toHaveLength(1);
    expect(Array.isArray(messages[0].content)).toBe(true);
  });

  it('maps HTTP errors and evaluates failover eligibility', () => {
    const rateLimited = mapProviderError({
      statusCode: 429,
      message: 'Rate limit exceeded',
      responseHeaders: { 'retry-after': '12' },
    });
    expect(rateLimited.type).toBe('rate_limit');
    expect(rateLimited.retryable).toBe(true);
    expect(rateLimited.retryAfterMs).toBe(12000);
    expect(shouldTriggerFailover(rateLimited)).toBe(true);

    const authErr = mapProviderError({ statusCode: 401, message: 'Invalid API key' });
    expect(authErr.type).toBe('auth_error');
    expect(authErr.retryable).toBe(false);
    expect(shouldTriggerFailover(authErr)).toBe(false);
  });
});

describe('UTC Usage Periods & Zero Budget Enforcement', () => {
  beforeEach(() => {
    mockRedisGet.mockReset();
    mockDbSelectWhere.mockReset();
  });

  it('computes UTC boundaries for day, week, and month cleanly', () => {
    const sample = new Date('2026-11-27T18:45:12.000Z'); // Friday UTC
    expect(getPeriodStartUtc('day', sample).toISOString()).toBe('2026-11-27T00:00:00.000Z');
    expect(getPeriodStartUtc('week', sample).toISOString()).toBe('2026-11-23T00:00:00.000Z'); // Monday UTC
    expect(getPeriodStartUtc('month', sample).toISOString()).toBe('2026-11-01T00:00:00.000Z');
  });

  it('enforces explicit 0 token limit (not skipped as falsy)', async () => {
    mockRedisGet.mockResolvedValue(
      JSON.stringify({
        dailyEnabled: true,
        dailyTokenLimit: 0,
      }),
    );
    mockDbSelectWhere.mockResolvedValue([{ totalTokens: '10', totalCost: '0.001' }]);

    const res = await checkBudget('ws-1');
    expect(res.allowed).toBe(false);
    expect(res.reason).toMatch(/daily token limit/i);
  });
});
