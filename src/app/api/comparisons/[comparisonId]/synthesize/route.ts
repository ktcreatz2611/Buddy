import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { comparisonResponses, credentials, models } from '@/lib/db/schema';
import { comparisonQueue } from '@/lib/worker/queues';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { isValidUuid, parseJson, requireAuth, requireComparisonAccess } from '@/lib/api/auth-guard';
import { checkBudget } from '@/lib/usage/budget';

const synthesizeSchema = z.object({
  modelId: z.string().min(1),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ comparisonId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { comparisonId } = await params;
  const access = await requireComparisonAccess(comparisonId, authResult.userId);
  if ('response' in access) return access.response;

  const parsed = await parseJson(req, synthesizeSchema);
  if ('response' in parsed) return parsed.response;

  const workspaceId = access.workspaceId;

  try {
    const budgetCheck = await checkBudget(workspaceId);
    if (!budgetCheck.allowed) {
      return NextResponse.json({ error: budgetCheck.reason || 'Workspace budget exceeded' }, { status: 429 });
    }

    const completedResponses = access.comparison.responses.filter((r) => r.status === 'complete');
    if (completedResponses.length === 0) {
      return NextResponse.json({ error: 'No completed responses to synthesize' }, { status: 400 });
    }

    const requestedModel = parsed.data.modelId;
    const model = isValidUuid(requestedModel)
      ? await db.query.models.findFirst({ where: eq(models.id, requestedModel), with: { provider: true } })
      : await db.query.models.findFirst({ where: eq(models.modelId, requestedModel), with: { provider: true } });

    if (!model || !model.provider) {
      return NextResponse.json({ error: 'Model not found' }, { status: 404 });
    }

    const cred = await db.query.credentials.findFirst({
      where: and(
        eq(credentials.workspaceId, workspaceId),
        eq(credentials.providerId, model.provider.id),
      ),
    });
    if (!cred) {
      return NextResponse.json({ error: 'Credential not found for this workspace' }, { status: 400 });
    }

    const synthesisPrompt = `You have been given multiple AI responses to the same question: "${access.comparison.prompt}"

Here are the responses:
${completedResponses.map((r, i) => `--- Response ${i + 1} (${r.modelName}) ---\n${r.content}\n`).join('\n')}

Please analyze their strengths and differences, reconcile contradictions, and provide a comprehensive synthesized answer combining the best parts of all responses.`;

    const [synthesisResponse] = await db
      .insert(comparisonResponses)
      .values({
        comparisonId,
        modelId: model.id,
        providerId: model.provider.type,
        modelKey: model.modelId,
        modelName: `${model.name} (Synthesis)`,
      })
      .returning();

    await comparisonQueue.add(
      'generate',
      {
        comparisonResponseId: synthesisResponse.id,
        comparisonId,
        workspaceId,
        userId: authResult.userId,
        providerId: model.provider.type,
        modelId: model.id,
        modelKey: model.modelId,
        credentialId: cred.id,
        prompt: synthesisPrompt,
      },
      { jobId: synthesisResponse.id },
    );

    return NextResponse.json({ id: synthesisResponse.id }, { status: 201 });
  } catch (error) {
    console.error('Error creating synthesis:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
