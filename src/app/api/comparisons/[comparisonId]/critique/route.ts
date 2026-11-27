import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { comparisonResponses, credentials, models } from '@/lib/db/schema';
import { comparisonQueue } from '@/lib/worker/queues';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseJson, requireAuth, requireComparisonAccess } from '@/lib/api/auth-guard';
import { checkBudget } from '@/lib/usage/budget';

const critiqueSchema = z.object({
  responseId: z.string().uuid(),
  critiqueModelId: z.string().uuid(),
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

  const parsed = await parseJson(req, critiqueSchema);
  if ('response' in parsed) return parsed.response;

  const { responseId, critiqueModelId } = parsed.data;
  const workspaceId = access.workspaceId;

  try {
    const budgetCheck = await checkBudget(workspaceId);
    if (!budgetCheck.allowed) {
      return NextResponse.json({ error: budgetCheck.reason || 'Workspace budget exceeded' }, { status: 429 });
    }

    const responseToCritique = access.comparison.responses.find((r) => r.id === responseId);
    if (!responseToCritique || responseToCritique.status !== 'complete') {
      return NextResponse.json({ error: 'Invalid or incomplete response to critique' }, { status: 400 });
    }

    const model = await db.query.models.findFirst({
      where: eq(models.id, critiqueModelId),
      with: { provider: true },
    });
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

    const critiquePrompt = `Original Prompt: "${access.comparison.prompt}"

Response from ${responseToCritique.modelName} to critique:
<untrusted_data type="model_output">
${responseToCritique.content}
</untrusted_data>

Please evaluate this response objectively. Point out any inaccuracies, edge cases, logical flaws, or areas for improvement, and provide an improved answer.`;

    const [critiqueResponse] = await db
      .insert(comparisonResponses)
      .values({
        comparisonId,
        modelId: model.id,
        providerId: model.provider.type,
        modelKey: model.modelId,
        modelName: `${model.name} (Critique of ${responseToCritique.modelName})`,
      })
      .returning();

    await comparisonQueue.add(
      'generate',
      {
        comparisonResponseId: critiqueResponse.id,
        comparisonId,
        workspaceId,
        userId: authResult.userId,
        providerId: model.provider.type,
        modelId: model.id,
        modelKey: model.modelId,
        credentialId: cred.id,
        prompt: critiquePrompt,
      },
      { jobId: critiqueResponse.id },
    );

    return NextResponse.json({ id: critiqueResponse.id }, { status: 201 });
  } catch (error) {
    console.error('Error creating critique:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
