import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { models } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { isValidUuid, parseJson, requireAuth } from '@/lib/api/auth-guard';

const patchModelSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  isEnabled: z.boolean().optional(),
  capabilities: z.record(z.unknown()).optional(),
  maxContextTokens: z.number().int().positive().optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  pricing: z
    .object({
      inputPricePerMToken: z.union([z.string(), z.number()]).optional(),
      outputPricePerMToken: z.union([z.string(), z.number()]).optional(),
    })
    .optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ providerId: string; modelId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { providerId, modelId } = await params;
  if (!isValidUuid(providerId) || !isValidUuid(modelId)) {
    return NextResponse.json({ error: 'Invalid providerId or modelId' }, { status: 400 });
  }

  const parsed = await parseJson(request, patchModelSchema);
  if ('response' in parsed) return parsed.response;

  try {
    const { name, isEnabled, pricing, capabilities, maxContextTokens, maxOutputTokens } = parsed.data;
    const updates: Partial<typeof models.$inferInsert> = { updatedAt: new Date() };

    if (name !== undefined) updates.name = name;
    if (isEnabled !== undefined) updates.isEnabled = isEnabled;
    if (capabilities !== undefined) updates.capabilities = capabilities;
    if (maxContextTokens !== undefined) updates.maxContextTokens = maxContextTokens;
    if (maxOutputTokens !== undefined) updates.maxOutputTokens = maxOutputTokens;
    if (pricing?.inputPricePerMToken !== undefined) {
      updates.inputPricePerMToken = String(pricing.inputPricePerMToken);
    }
    if (pricing?.outputPricePerMToken !== undefined) {
      updates.outputPricePerMToken = String(pricing.outputPricePerMToken);
    }

    const [updated] = await db
      .update(models)
      .set(updates)
      .where(and(eq(models.id, modelId), eq(models.providerId, providerId)))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: 'Model not found' }, { status: 404 });
    }

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating model:', error);
    return NextResponse.json({ error: 'Failed to update model' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ providerId: string; modelId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { providerId, modelId } = await params;
  if (!isValidUuid(providerId) || !isValidUuid(modelId)) {
    return NextResponse.json({ error: 'Invalid providerId or modelId' }, { status: 400 });
  }

  try {
    const deleted = await db
      .delete(models)
      .where(and(eq(models.id, modelId), eq(models.providerId, providerId)))
      .returning({ id: models.id });

    if (deleted.length === 0) {
      return NextResponse.json({ error: 'Model not found' }, { status: 404 });
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Error deleting model:', error);
    return NextResponse.json({ error: 'Cannot delete model while referenced by existing records' }, { status: 409 });
  }
}
