import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  comparisons,
  comparisonResponses,
  credentials,
  models,
  auditEvents,
  conversations,
  projects,
} from '@/lib/db/schema';
import { comparisonQueue } from '@/lib/worker/queues';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  getUserPrimaryWorkspaceId,
  parseJson,
  requireAuth,
  requireConversationAccess,
  requireWorkspaceMember,
} from '@/lib/api/auth-guard';
import { checkBudget } from '@/lib/usage/budget';

const createComparisonSchema = z.object({
  conversationId: z.string().uuid().optional(),
  workspaceId: z.string().uuid().optional(),
  prompt: z.string().trim().min(1).max(100000),
  models: z
    .array(
      z.object({
        modelId: z.string().uuid(),
        providerId: z.string().uuid().optional(),
        modelKey: z.string().optional(),
        modelName: z.string().optional(),
      }),
    )
    .min(2)
    .max(4),
});

export async function POST(req: Request) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(req, createComparisonSchema);
  if ('response' in parsed) return parsed.response;

  const { conversationId, prompt, models: requestedModels } = parsed.data;
  let workspaceId = parsed.data.workspaceId ?? null;

  try {
    if (conversationId) {
      const convAccess = await requireConversationAccess(conversationId, authResult.userId);
      if ('response' in convAccess) return convAccess.response;
      workspaceId = convAccess.workspaceId;
    } else if (workspaceId) {
      const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
      if ('response' in memberCheck) return memberCheck.response;
    } else {
      workspaceId = await getUserPrimaryWorkspaceId(authResult.userId);
    }

    if (!workspaceId) {
      return NextResponse.json({ error: 'No workspace found for user' }, { status: 400 });
    }

    const budgetCheck = await checkBudget(workspaceId);
    if (!budgetCheck.allowed) {
      return NextResponse.json({ error: budgetCheck.reason || 'Workspace budget exceeded' }, { status: 429 });
    }

    const resolvedTargets: Array<{
      modelId: string;
      providerDbId: string;
      providerType: string;
      modelKey: string;
      modelName: string;
      credentialId: string;
    }> = [];

    for (const item of requestedModels) {
      const dbModel = await db.query.models.findFirst({
        where: eq(models.id, item.modelId),
        with: { provider: true },
      });
      if (!dbModel || !dbModel.provider || !dbModel.isEnabled || !dbModel.provider.isEnabled) {
        return NextResponse.json({ error: `Invalid or disabled model: ${item.modelId}` }, { status: 400 });
      }

      const cred = await db.query.credentials.findFirst({
        where: and(
          eq(credentials.workspaceId, workspaceId),
          eq(credentials.providerId, dbModel.provider.id),
        ),
      });
      if (!cred) {
        return NextResponse.json(
          { error: `No API credential configured in this workspace for ${dbModel.provider.name}` },
          { status: 400 },
        );
      }

      resolvedTargets.push({
        modelId: dbModel.id,
        providerDbId: dbModel.provider.id,
        providerType: dbModel.provider.type,
        modelKey: dbModel.modelId,
        modelName: item.modelName || dbModel.name,
        credentialId: cred.id,
      });
    }

    const { comparison, insertedResponses } = await db.transaction(async (tx) => {
      const [comp] = await tx
        .insert(comparisons)
        .values({ conversationId: conversationId ?? null, prompt })
        .returning();

      const rows = await tx
        .insert(comparisonResponses)
        .values(
          resolvedTargets.map((t) => ({
            comparisonId: comp.id,
            modelId: t.modelId,
            providerId: t.providerType,
            modelKey: t.modelKey,
            modelName: t.modelName,
          })),
        )
        .returning();

      await tx.insert(auditEvents).values({
        workspaceId,
        userId: authResult.userId,
        action: 'comparison.create',
        entityType: 'comparison',
        entityId: comp.id,
        details: { modelCount: rows.length },
      });

      return { comparison: comp, insertedResponses: rows };
    });

    await Promise.all(
      insertedResponses.map((resp, idx) =>
        comparisonQueue.add(
          'generate',
          {
            comparisonResponseId: resp.id,
            comparisonId: comparison.id,
            workspaceId: workspaceId!,
            userId: authResult.userId,
            providerId: resolvedTargets[idx].providerType,
            modelId: resolvedTargets[idx].modelId,
            modelKey: resolvedTargets[idx].modelKey,
            credentialId: resolvedTargets[idx].credentialId,
            prompt,
          },
          { jobId: resp.id },
        ),
      ),
    );

    return NextResponse.json(
      { id: comparison.id, responseIds: insertedResponses.map((r) => r.id) },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error creating comparison:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const url = new URL(req.url);
  const conversationId = url.searchParams.get('conversationId');
  let workspaceId = url.searchParams.get('workspaceId');

  try {
    if (conversationId) {
      const access = await requireConversationAccess(conversationId, authResult.userId);
      if ('response' in access) return access.response;

      const items = await db.query.comparisons.findMany({
        where: eq(comparisons.conversationId, conversationId),
        with: { responses: true },
        orderBy: [desc(comparisons.createdAt)],
        limit: 20,
      });
      return NextResponse.json({ data: items });
    }

    if (workspaceId) {
      const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
      if ('response' in memberCheck) return memberCheck.response;
    } else {
      workspaceId = await getUserPrimaryWorkspaceId(authResult.userId);
      if (!workspaceId) return NextResponse.json({ data: [] });
    }

    const [auditOwned, convRows] = await Promise.all([
      db
        .select({ entityId: auditEvents.entityId })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.workspaceId, workspaceId),
            eq(auditEvents.entityType, 'comparison'),
          ),
        ),
      db
        .select({ id: conversations.id })
        .from(conversations)
        .innerJoin(projects, eq(conversations.projectId, projects.id))
        .where(eq(projects.workspaceId, workspaceId)),
    ]);

    const ownedIds = auditOwned.map((a) => a.entityId).filter((id): id is string => Boolean(id));
    const convIds = convRows.map((c) => c.id);

    const filters = [];
    if (ownedIds.length > 0) filters.push(inArray(comparisons.id, ownedIds));
    if (convIds.length > 0) filters.push(inArray(comparisons.conversationId, convIds));

    if (filters.length === 0) {
      return NextResponse.json({ data: [] });
    }

    const items = await db.query.comparisons.findMany({
      where: or(...filters),
      with: { responses: true },
      orderBy: [desc(comparisons.createdAt)],
      limit: 20,
    });

    return NextResponse.json({ data: items });
  } catch (error) {
    console.error('Error listing comparisons:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
