import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { models, providers, usageRecords } from '@/lib/db/schema';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { getPeriodStartUtc, getUsageStats } from '@/lib/usage/budget';
import { requireAuth, requireWorkspaceMember } from '@/lib/api/auth-guard';

const PERIODS = new Set(['day', 'week', 'month'] as const);

export async function GET(req: NextRequest) {
  const authRes = await requireAuth();
  if ('response' in authRes) return authRes.response;

  const { searchParams } = new URL(req.url);
  const workspaceId = searchParams.get('workspaceId');
  const rawPeriod = searchParams.get('period') || 'month';
  const period = PERIODS.has(rawPeriod as 'day' | 'week' | 'month')
    ? (rawPeriod as 'day' | 'week' | 'month')
    : 'month';

  if (!workspaceId) {
    return NextResponse.json({ error: 'workspaceId is required' }, { status: 400 });
  }

  const memberCheck = await requireWorkspaceMember(workspaceId, authRes.userId);
  if ('response' in memberCheck) return memberCheck.response;

  try {
    const startDate = getPeriodStartUtc(period);
    const periodFilter = and(
      eq(usageRecords.workspaceId, workspaceId),
      gte(usageRecords.createdAt, startDate),
    );

    const chartStartDate = new Date();
    chartStartDate.setUTCHours(0, 0, 0, 0);
    chartStartDate.setUTCDate(chartStartDate.getUTCDate() - 13);

    const [stats, providerStats, modelStats, dailyRows, recentRecords] = await Promise.all([
      getUsageStats(workspaceId, period),
      db
        .select({
          providerId: usageRecords.providerId,
          providerName: providers.name,
          providerType: providers.type,
          totalTokens: sql<string>`coalesce(sum(${usageRecords.totalTokens}), 0)`,
          totalCost: sql<string>`coalesce(sum(${usageRecords.costEstimate}), 0)`,
        })
        .from(usageRecords)
        .innerJoin(providers, eq(usageRecords.providerId, providers.id))
        .where(periodFilter)
        .groupBy(usageRecords.providerId, providers.name, providers.type)
        .execute(),
      db
        .select({
          modelId: usageRecords.modelId,
          modelName: models.name,
          modelIdentifier: models.modelId,
          totalTokens: sql<string>`coalesce(sum(${usageRecords.totalTokens}), 0)`,
          totalCost: sql<string>`coalesce(sum(${usageRecords.costEstimate}), 0)`,
        })
        .from(usageRecords)
        .innerJoin(models, eq(usageRecords.modelId, models.id))
        .where(periodFilter)
        .groupBy(usageRecords.modelId, models.name, models.modelId)
        .execute(),
      db
        .select({
          day: sql<string>`to_char(date_trunc('day', ${usageRecords.createdAt} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`,
          totalTokens: sql<string>`coalesce(sum(${usageRecords.totalTokens}), 0)`,
          totalCost: sql<string>`coalesce(sum(${usageRecords.costEstimate}), 0)`,
        })
        .from(usageRecords)
        .where(
          and(
            eq(usageRecords.workspaceId, workspaceId),
            gte(usageRecords.createdAt, chartStartDate),
          ),
        )
        .groupBy(sql`date_trunc('day', ${usageRecords.createdAt} AT TIME ZONE 'UTC')`)
        .execute(),
      db
        .select({
          id: usageRecords.id,
          operation: usageRecords.operation,
          totalTokens: usageRecords.totalTokens,
          costEstimate: usageRecords.costEstimate,
          createdAt: usageRecords.createdAt,
          modelName: models.name,
        })
        .from(usageRecords)
        .leftJoin(models, eq(usageRecords.modelId, models.id))
        .where(eq(usageRecords.workspaceId, workspaceId))
        .orderBy(desc(usageRecords.createdAt))
        .limit(10)
        .execute(),
    ]);

    const dailyMap = new Map(
      dailyRows.map((row) => [
        row.day,
        {
          tokens: Number(row.totalTokens) || 0,
          cost: Number(row.totalCost) || 0,
        },
      ]),
    );

    const dailySeries: Array<{ date: string; tokens: number; cost: number }> = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(chartStartDate.getTime());
      d.setUTCDate(chartStartDate.getUTCDate() + i);
      const isoDay = d.toISOString().slice(0, 10);
      const found = dailyMap.get(isoDay);
      dailySeries.push({
        date: isoDay,
        tokens: found?.tokens ?? 0,
        cost: found?.cost ?? 0,
      });
    }

    const tokensByProvider: Record<string, number> = {};
    const costByProvider: Record<string, number> = {};
    const providerBreakdown = providerStats.map((row) => {
      const tokens = Number(row.totalTokens) || 0;
      const cost = Number(row.totalCost) || 0;
      tokensByProvider[row.providerId] = tokens;
      costByProvider[row.providerId] = cost;
      return {
        id: row.providerId,
        name: row.providerName,
        type: row.providerType,
        tokens,
        cost,
      };
    });

    const tokensByModel: Record<string, number> = {};
    const modelBreakdown = modelStats.map((row) => {
      const tokens = Number(row.totalTokens) || 0;
      const cost = Number(row.totalCost) || 0;
      tokensByModel[row.modelId] = tokens;
      return {
        id: row.modelId,
        name: row.modelName,
        modelId: row.modelIdentifier,
        tokens,
        cost,
      };
    });

    return NextResponse.json({
      period,
      periodStart: startDate.toISOString(),
      totalTokens: stats.totalTokens,
      totalCost: stats.totalCost,
      tokensByProvider,
      costByProvider,
      tokensByModel,
      providers: providerBreakdown,
      models: modelBreakdown,
      dailySeries,
      recentRecords: recentRecords.map((r) => ({
        id: r.id,
        operation: r.operation,
        totalTokens: r.totalTokens ?? 0,
        costEstimate: Number(r.costEstimate ?? 0) || 0,
        modelName: r.modelName ?? 'Unknown model',
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('[GET /api/usage] Error:', error);
    return NextResponse.json({ error: 'Failed to load usage statistics' }, { status: 500 });
  }
}
