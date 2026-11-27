import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { memories } from '@/lib/db/schema/memories';
import { conversations, projects, workspaceMembers } from '@/lib/db/schema';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { isSecretLike, redactSecrets } from '@/lib/memory/secret-denylist';
import {
  parseJson,
  requireAuth,
  requireConversationAccess,
  requireProjectAccess,
  requireWorkspaceMember,
} from '@/lib/api/auth-guard';

const scopeSchema = z.enum(['global', 'workspace', 'project', 'conversation']);

const createMemorySchema = z.object({
  scope: scopeSchema,
  scopeId: z.string().uuid().nullable().optional(),
  key: z.string().trim().min(1).max(200),
  value: z.unknown(),
});

export async function GET(request: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { searchParams } = new URL(request.url);
  const scopeParam = searchParams.get('scope') || 'all';
  const scopeId = searchParams.get('scopeId');

  try {
    if (scopeParam === 'all') {
      const memberships = await db
        .select({ workspaceId: workspaceMembers.workspaceId })
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, authResult.userId));
      const wsIds = memberships.map((m) => m.workspaceId);

      const projRows = wsIds.length
        ? await db.select({ id: projects.id }).from(projects).where(inArray(projects.workspaceId, wsIds))
        : [];
      const projIds = projRows.map((p) => p.id);

      const convRows = projIds.length
        ? await db.select({ id: conversations.id }).from(conversations).where(inArray(conversations.projectId, projIds))
        : [];
      const convIds = convRows.map((c) => c.id);

      const scopeFilters = [
        and(eq(memories.scope, 'global'), eq(memories.scopeId, authResult.userId)),
      ];
      if (wsIds.length > 0) {
        scopeFilters.push(and(eq(memories.scope, 'workspace'), inArray(memories.scopeId, wsIds)));
      }
      if (projIds.length > 0) {
        scopeFilters.push(and(eq(memories.scope, 'project'), inArray(memories.scopeId, projIds)));
      }
      if (convIds.length > 0) {
        scopeFilters.push(and(eq(memories.scope, 'conversation'), inArray(memories.scopeId, convIds)));
      }

      const results = await db.query.memories.findMany({
        where: or(...scopeFilters),
        orderBy: [desc(memories.updatedAt)],
      });
      return NextResponse.json({ memories: results });
    }

    const parsedScope = scopeSchema.safeParse(scopeParam);
    if (!parsedScope.success) {
      return NextResponse.json({ error: 'Invalid scope parameter' }, { status: 400 });
    }

    const scope = parsedScope.data;

    if (scope === 'global') {
      const results = await db.query.memories.findMany({
        where: and(eq(memories.scope, 'global'), eq(memories.scopeId, authResult.userId)),
        orderBy: [desc(memories.updatedAt)],
      });
      return NextResponse.json({ memories: results });
    }

    if (!scopeId) {
      return NextResponse.json({ error: 'scopeId is required for non-global scopes' }, { status: 400 });
    }

    if (scope === 'workspace') {
      const access = await requireWorkspaceMember(scopeId, authResult.userId);
      if ('response' in access) return access.response;
    } else if (scope === 'project') {
      const access = await requireProjectAccess(scopeId, authResult.userId);
      if ('response' in access) return access.response;
    } else {
      const access = await requireConversationAccess(scopeId, authResult.userId);
      if ('response' in access) return access.response;
    }

    const results = await db.query.memories.findMany({
      where: and(eq(memories.scope, scope), eq(memories.scopeId, scopeId)),
      orderBy: [desc(memories.updatedAt)],
    });

    return NextResponse.json({ memories: results });
  } catch (error) {
    console.error('Error listing memories:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(request, createMemorySchema);
  if ('response' in parsed) return parsed.response;

  const { scope, scopeId, key, value } = parsed.data;
  if (value === undefined) {
    return NextResponse.json({ error: 'value is required' }, { status: 400 });
  }

  let resolvedScopeId: string;
  if (scope === 'global') {
    resolvedScopeId = authResult.userId;
  } else {
    if (!scopeId) {
      return NextResponse.json({ error: 'scopeId is required for non-global scopes' }, { status: 400 });
    }
    if (scope === 'workspace') {
      const access = await requireWorkspaceMember(scopeId, authResult.userId);
      if ('response' in access) return access.response;
    } else if (scope === 'project') {
      const access = await requireProjectAccess(scopeId, authResult.userId);
      if ('response' in access) return access.response;
    } else {
      const access = await requireConversationAccess(scopeId, authResult.userId);
      if ('response' in access) return access.response;
    }
    resolvedScopeId = scopeId;
  }

  if (isSecretLike(key, value)) {
    return NextResponse.json({ error: 'Cannot save memory containing secrets or sensitive keys' }, { status: 400 });
  }

  try {
    const cleanValue =
      typeof value === 'string' ? redactSecrets(value) : JSON.parse(redactSecrets(JSON.stringify(value)));

    const [created] = await db
      .insert(memories)
      .values({
        scope,
        scopeId: resolvedScopeId,
        key,
        value: cleanValue,
        source: 'user',
      })
      .returning();

    return NextResponse.json({ memory: created }, { status: 201 });
  } catch (error) {
    console.error('Error creating memory:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
