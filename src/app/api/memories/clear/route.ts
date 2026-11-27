import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { memories } from '@/lib/db/schema/memories';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  parseJson,
  requireAuth,
  requireConversationAccess,
  requireProjectAccess,
  requireWorkspaceMember,
} from '@/lib/api/auth-guard';
import { logAuditEvent } from '@/lib/usage/audit-logger';

const clearSchema = z.object({
  scope: z.enum(['global', 'workspace', 'project', 'conversation']),
  scopeId: z.string().uuid().nullable().optional(),
});

export async function POST(request: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const confirmHeader = request.headers.get('X-Confirm-Clear');
  if (confirmHeader !== 'true') {
    return NextResponse.json({ error: 'Missing X-Confirm-Clear header' }, { status: 400 });
  }

  const parsed = await parseJson(request, clearSchema);
  if ('response' in parsed) return parsed.response;

  const { scope, scopeId } = parsed.data;
  let targetScopeId = scopeId ?? null;
  let workspaceIdForAudit: string | undefined;

  if (scope === 'global') {
    targetScopeId = authResult.userId;
  } else {
    if (!targetScopeId) {
      return NextResponse.json({ error: 'scopeId is required for non-global scopes' }, { status: 400 });
    }
    if (scope === 'workspace') {
      const access = await requireWorkspaceMember(targetScopeId, authResult.userId);
      if ('response' in access) return access.response;
      workspaceIdForAudit = targetScopeId;
    } else if (scope === 'project') {
      const access = await requireProjectAccess(targetScopeId, authResult.userId);
      if ('response' in access) return access.response;
      workspaceIdForAudit = access.workspaceId;
    } else {
      const access = await requireConversationAccess(targetScopeId, authResult.userId);
      if ('response' in access) return access.response;
      workspaceIdForAudit = access.workspaceId;
    }
  }

  try {
    const result = await db
      .delete(memories)
      .where(and(eq(memories.scope, scope), eq(memories.scopeId, targetScopeId)))
      .returning();

    await logAuditEvent({
      action: 'memory.clear',
      userId: authResult.userId,
      workspaceId: workspaceIdForAudit,
      resourceType: 'memory_scope',
      resourceId: targetScopeId,
      metadata: { scope, deletedCount: result.length },
    });

    return NextResponse.json({ success: true, deletedCount: result.length });
  } catch (error) {
    console.error('Error clearing memories:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
