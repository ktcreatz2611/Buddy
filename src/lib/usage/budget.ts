import { db } from '@/lib/db';
import { usageRecords } from '@/lib/db/schema';
import { eq, and, gte, sql } from 'drizzle-orm';
import { redis } from '@/lib/redis';
import { z } from 'zod';

export const budgetConfigSchema = z.object({
  dailyEnabled: z.boolean().optional(),
  monthlyEnabled: z.boolean().optional(),
  dailyTokenLimit: z.number().int().min(0).optional(),
  dailyCostLimit: z.number().min(0).optional(),
  monthlyTokenLimit: z.number().int().min(0).optional(),
  monthlyCostLimit: z.number().min(0).optional(),
  warningThreshold: z.number().min(1).max(100).optional(),
});

export type BudgetConfig = z.infer<typeof budgetConfigSchema>;

export interface UsageStats {
  totalTokens: number;
  totalCost: number;
}

export function getPeriodStartUtc(period: 'day' | 'week' | 'month', now: Date = new Date()): Date {
  const d = new Date(now.getTime());
  if (period === 'day') {
    d.setUTCHours(0, 0, 0, 0);
  } else if (period === 'week') {
    const day = d.getUTCDay();
    const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
    d.setUTCDate(diff);
    d.setUTCHours(0, 0, 0, 0);
  } else if (period === 'month') {
    d.setUTCDate(1);
    d.setUTCHours(0, 0, 0, 0);
  }
  return d;
}

async function getStatsFrom(workspaceId: string, startDate: Date): Promise<UsageStats> {
  const result = await db
    .select({
      totalTokens: sql<string>`coalesce(sum(${usageRecords.totalTokens}), 0)`,
      totalCost: sql<string>`coalesce(sum(${usageRecords.costEstimate}), 0)`,
    })
    .from(usageRecords)
    .where(and(eq(usageRecords.workspaceId, workspaceId), gte(usageRecords.createdAt, startDate)))
    .execute();

  return {
    totalTokens: Number(result[0]?.totalTokens ?? 0) || 0,
    totalCost: Number(result[0]?.totalCost ?? 0) || 0,
  };
}

/**
 * Get usage stats by UTC period.
 */
export async function getUsageStats(workspaceId: string, period: 'day' | 'week' | 'month'): Promise<UsageStats> {
  return getStatsFrom(workspaceId, getPeriodStartUtc(period));
}

export async function getBudgetConfig(workspaceId: string): Promise<BudgetConfig> {
  try {
    const data = await redis.get(`workspace:${workspaceId}:budget`);
    if (data) {
      const parsed = budgetConfigSchema.safeParse(JSON.parse(data));
      if (parsed.success) return parsed.data;
    }
  } catch {
    // Graceful fallback if Redis is temporarily unavailable
  }
  return {};
}

export async function setBudgetConfig(workspaceId: string, config: BudgetConfig): Promise<BudgetConfig> {
  const validated = budgetConfigSchema.parse(config);
  await redis.set(`workspace:${workspaceId}:budget`, JSON.stringify(validated));
  return validated;
}

/**
 * Checks whether a workspace is within its configured daily/monthly token & cost limits.
 */
export async function checkBudget(workspaceId: string): Promise<{
  allowed: boolean;
  reason?: string;
  usage: { dailyTokens: number; dailyCost: number; monthlyTokens: number; monthlyCost: number };
}> {
  const [budget, dailyStats, monthlyStats] = await Promise.all([
    getBudgetConfig(workspaceId),
    getUsageStats(workspaceId, 'day'),
    getUsageStats(workspaceId, 'month'),
  ]);

  const usage = {
    dailyTokens: dailyStats.totalTokens,
    dailyCost: dailyStats.totalCost,
    monthlyTokens: monthlyStats.totalTokens,
    monthlyCost: monthlyStats.totalCost,
  };

  const enforceDaily = budget.dailyEnabled !== false;
  const enforceMonthly = budget.monthlyEnabled !== false;

  if (enforceDaily && budget.dailyTokenLimit !== undefined && usage.dailyTokens >= budget.dailyTokenLimit) {
    return { allowed: false, reason: 'Daily token limit exceeded', usage };
  }
  if (enforceDaily && budget.dailyCostLimit !== undefined && usage.dailyCost >= budget.dailyCostLimit) {
    return { allowed: false, reason: 'Daily cost limit exceeded', usage };
  }
  if (enforceMonthly && budget.monthlyTokenLimit !== undefined && usage.monthlyTokens >= budget.monthlyTokenLimit) {
    return { allowed: false, reason: 'Monthly token limit exceeded', usage };
  }
  if (enforceMonthly && budget.monthlyCostLimit !== undefined && usage.monthlyCost >= budget.monthlyCostLimit) {
    return { allowed: false, reason: 'Monthly cost limit exceeded', usage };
  }

  return { allowed: true, usage };
}

/**
 * Record a usage event safely.
 */
export async function recordUsage(record: {
  workspaceId: string;
  userId: string;
  providerId: string;
  modelId: string;
  messageId?: string;
  researchSessionId?: string;
  operation: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costEstimate?: number;
}): Promise<void> {
  const safeIn =
    typeof record.inputTokens === 'number' && Number.isFinite(record.inputTokens) ? Math.max(0, Math.round(record.inputTokens)) : 0;
  const safeOut =
    typeof record.outputTokens === 'number' && Number.isFinite(record.outputTokens) ? Math.max(0, Math.round(record.outputTokens)) : 0;
  const safeTotal =
    typeof record.totalTokens === 'number' && Number.isFinite(record.totalTokens)
      ? Math.max(0, Math.round(record.totalTokens))
      : safeIn + safeOut;
  const costVal =
    typeof record.costEstimate === 'number' && Number.isFinite(record.costEstimate)
      ? record.costEstimate.toFixed(6)
      : null;

  await db
    .insert(usageRecords)
    .values({
      workspaceId: record.workspaceId,
      userId: record.userId,
      providerId: record.providerId,
      modelId: record.modelId,
      messageId: record.messageId,
      researchSessionId: record.researchSessionId,
      operation: record.operation,
      inputTokens: safeIn,
      outputTokens: safeOut,
      totalTokens: safeTotal,
      costEstimate: costVal,
    })
    .execute();
}
