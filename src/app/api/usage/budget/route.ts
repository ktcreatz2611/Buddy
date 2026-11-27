import { NextRequest, NextResponse } from 'next/server';
import {
  budgetConfigSchema,
  getBudgetConfig,
  getUsageStats,
  setBudgetConfig,
} from '@/lib/usage/budget';
import { logAuditEvent } from '@/lib/usage/audit-logger';
import { parseJson, requireAuth, requireWorkspaceMember } from '@/lib/api/auth-guard';

export async function GET(req: NextRequest) {
  const authRes = await requireAuth();
  if ('response' in authRes) return authRes.response;

  const { searchParams } = new URL(req.url);
  const workspaceId = searchParams.get('workspaceId');
  if (!workspaceId) {
    return NextResponse.json({ error: 'workspaceId is required' }, { status: 400 });
  }

  const memberCheck = await requireWorkspaceMember(workspaceId, authRes.userId);
  if ('response' in memberCheck) return memberCheck.response;

  try {
    const [config, dailyStats, monthlyStats] = await Promise.all([
      getBudgetConfig(workspaceId),
      getUsageStats(workspaceId, 'day'),
      getUsageStats(workspaceId, 'month'),
    ]);

    return NextResponse.json({
      ...config,
      usage: {
        dailyTokens: dailyStats.totalTokens,
        dailyCost: dailyStats.totalCost,
        monthlyTokens: monthlyStats.totalTokens,
        monthlyCost: monthlyStats.totalCost,
      },
    });
  } catch (error) {
    console.error('[GET /api/usage/budget] Error:', error);
    return NextResponse.json({ error: 'Failed to load budget configuration' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const authRes = await requireAuth();
  if ('response' in authRes) return authRes.response;

  const { searchParams } = new URL(req.url);
  const workspaceId = searchParams.get('workspaceId');
  if (!workspaceId) {
    return NextResponse.json({ error: 'workspaceId is required' }, { status: 400 });
  }

  const memberCheck = await requireWorkspaceMember(workspaceId, authRes.userId);
  if ('response' in memberCheck) return memberCheck.response;

  if (memberCheck.member.role === 'viewer') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const parsed = await parseJson(req, budgetConfigSchema);
  if ('response' in parsed) return parsed.response;

  try {
    const saved = await setBudgetConfig(workspaceId, parsed.data);
    await logAuditEvent({
      action: 'budget.updated',
      userId: authRes.userId,
      workspaceId,
      resourceType: 'workspace',
      resourceId: workspaceId,
      metadata: saved as Record<string, unknown>,
    });

    return NextResponse.json({ success: true, config: saved });
  } catch (error) {
    console.error('[PUT /api/usage/budget] Error:', error);
    return NextResponse.json({ error: 'Failed to update budget configuration' }, { status: 500 });
  }
}
