import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { comparisons, comparisonResponses, credentials, models } from '@/lib/db/schema';
import { comparisonQueue } from '@/lib/worker/queues';
import { and, eq } from 'drizzle-orm';
import { redis } from '@/lib/redis';
import { isValidUuid, requireAuth, requireComparisonAccess } from '@/lib/api/auth-guard';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ comparisonId: string; responseId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { comparisonId, responseId } = await params;
  if (!isValidUuid(responseId)) {
    return NextResponse.json({ error: 'Invalid responseId' }, { status: 400 });
  }

  const access = await requireComparisonAccess(comparisonId, authResult.userId);
  if ('response' in access) return access.response;

  const workspaceId = access.workspaceId;

  try {
    const oldResponse = access.comparison.responses.find((r) => r.id === responseId);
    if (!oldResponse) {
      return NextResponse.json({ error: 'Response not found in comparison' }, { status: 404 });
    }

    const model = oldResponse.modelId
      ? await db.query.models.findFirst({
          where: eq(models.id, oldResponse.modelId),
          with: { provider: true },
        })
      : await db.query.models.findFirst({
          where: eq(models.modelId, oldResponse.modelKey),
          with: { provider: true },
        });

    if (!model || !model.provider) {
      return NextResponse.json({ error: 'Model or provider not found' }, { status: 404 });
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

    const newResponse = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(comparisonResponses)
        .values({
          comparisonId,
          modelId: model.id,
          providerId: model.provider.type,
          modelKey: oldResponse.modelKey,
          modelName: oldResponse.modelName,
        })
        .returning();

      await tx.delete(comparisonResponses).where(eq(comparisonResponses.id, oldResponse.id));
      await tx
        .update(comparisons)
        .set({ status: 'streaming', updatedAt: new Date() })
        .where(eq(comparisons.id, comparisonId));

      return inserted;
    });

    await redis.del(`cancel:comparison:response:${oldResponse.id}`).catch(() => {});

    await comparisonQueue.add(
      'generate',
      {
        comparisonResponseId: newResponse.id,
        comparisonId,
        workspaceId,
        userId: authResult.userId,
        providerId: model.provider.type,
        modelId: model.id,
        modelKey: oldResponse.modelKey,
        credentialId: cred.id,
        prompt: access.comparison.prompt,
      },
      { jobId: newResponse.id },
    );

    return NextResponse.json({ id: newResponse.id }, { status: 201 });
  } catch (error) {
    console.error('Error retrying comparison response:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
