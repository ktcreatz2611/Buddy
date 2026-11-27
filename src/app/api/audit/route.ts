import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditEvents, users } from '@/lib/db/schema';
import { and, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { requireAuth, requireWorkspaceMember } from '@/lib/api/auth-guard';

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export async function GET(req: NextRequest) {
  const authRes = await requireAuth();
  if ('response' in authRes) return authRes.response;

  const { searchParams } = new URL(req.url);
  const workspaceId = searchParams.get('workspaceId');
  const actionFilter = searchParams.get('action')?.trim();
  const queryFilter = searchParams.get('q')?.trim();

  const rawLimit = Number.parseInt(searchParams.get('limit') || '50', 10);
  const rawOffset = Number.parseInt(searchParams.get('offset') || '0', 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;

  if (!workspaceId) {
    return NextResponse.json({ error: 'workspaceId is required' }, { status: 400 });
  }

  const memberCheck = await requireWorkspaceMember(workspaceId, authRes.userId);
  if ('response' in memberCheck) return memberCheck.response;

  try {
    const filters: SQL[] = [eq(auditEvents.workspaceId, workspaceId)];

    if (actionFilter && actionFilter !== 'all') {
      const escaped = escapeLike(actionFilter);
      filters.push(ilike(auditEvents.action, `${escaped}%`));
    }

    if (queryFilter) {
      const escaped = `%${escapeLike(queryFilter)}%`;
      const searchCond = or(
        ilike(auditEvents.action, escaped),
        ilike(auditEvents.entityType, escaped),
      );
      if (searchCond) filters.push(searchCond);
    }

    const rows = await db
      .select({
        id: auditEvents.id,
        action: auditEvents.action,
        entityType: auditEvents.entityType,
        entityId: auditEvents.entityId,
        details: auditEvents.details,
        ipAddress: auditEvents.ipAddress,
        createdAt: auditEvents.createdAt,
        userName: users.name,
        userEmail: users.email,
      })
      .from(auditEvents)
      .leftJoin(users, eq(auditEvents.userId, users.id))
      .where(and(...filters))
      .orderBy(desc(auditEvents.createdAt))
      .limit(limit + 1)
      .offset(offset)
      .execute();

    const hasMore = rows.length > limit;
    const events = (hasMore ? rows.slice(0, limit) : rows).map((r) => ({
      id: r.id,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      details: (r.details as Record<string, unknown> | null) ?? {},
      ipAddress: r.ipAddress,
      createdAt: r.createdAt.toISOString(),
      user: r.userEmail || r.userName || 'System',
    }));

    return NextResponse.json({
      events,
      limit,
      offset,
      hasMore,
    });
  } catch (error) {
    console.error('[GET /api/audit] Error:', error);
    return NextResponse.json({ error: 'Failed to load audit log' }, { status: 500 });
  }
}
