import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { researchSessions, researchQuestions } from '@/lib/db/schema/research';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { researchQueue } from '@/lib/worker/queues';
import { parseJson, requireAuth, requireProjectAccess } from '@/lib/api/auth-guard';
import { checkBudget } from '@/lib/usage/budget';

const createResearchSchema = z.object({
  projectId: z.string().uuid(),
  question: z.string().trim().min(3).max(5000),
  title: z.string().trim().max(200).optional(),
  config: z
    .object({
      maxTurns: z.number().int().min(2).max(50).optional(),
      maxTokens: z.number().int().min(1000).max(1_000_000).optional(),
      maxCost: z.number().min(0.01).max(100).optional(),
      maxWallClockSeconds: z.number().int().min(30).max(3600).optional(),
      investigatorModelId: z.string().uuid().optional(),
      analystModelId: z.string().uuid().optional(),
    })
    .optional(),
});

export async function POST(req: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(req, createResearchSchema);
  if ('response' in parsed) return parsed.response;

  const { projectId, question, title, config } = parsed.data;
  const access = await requireProjectAccess(projectId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const budgetCheck = await checkBudget(access.workspaceId);
    if (!budgetCheck.allowed) {
      return NextResponse.json({ error: budgetCheck.reason || 'Workspace budget exceeded' }, { status: 429 });
    }

    const researchSession = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(researchSessions)
        .values({
          projectId,
          title: title || question.slice(0, 100),
          question,
          config: config || {},
          status: 'planning',
        })
        .returning();

      await tx.insert(researchQuestions).values([
        { sessionId: inserted.id, question: `What primary evidence supports or refutes: ${question}?`, priority: 2 },
        { sessionId: inserted.id, question: `What conflicting perspectives or caveats exist regarding ${question}?`, priority: 1 },
      ]);

      return inserted;
    });

    await researchQueue.add('research-job', { sessionId: researchSession.id }, { jobId: researchSession.id });

    return NextResponse.json(researchSession, { status: 201 });
  } catch (error) {
    console.error('Error creating research session:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get('projectId');
  if (!projectId) {
    return NextResponse.json({ error: 'Missing projectId' }, { status: 400 });
  }

  const access = await requireProjectAccess(projectId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const sessions = await db.query.researchSessions.findMany({
      where: eq(researchSessions.projectId, projectId),
      orderBy: [desc(researchSessions.createdAt)],
    });
    return NextResponse.json(sessions);
  } catch (error) {
    console.error('Error fetching research sessions:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
