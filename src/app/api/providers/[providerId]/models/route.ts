import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { models, providers } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { isValidUuid, parseJson, requireAuth } from '@/lib/api/auth-guard';

const createModelSchema = z.object({
  modelId: z.string().trim().min(1).max(200),
  name: z.string().trim().min(1).max(200),
  capabilities: z.record(z.unknown()).optional(),
  pricing: z
    .object({
      inputPricePerMToken: z.union([z.string(), z.number()]).optional(),
      outputPricePerMToken: z.union([z.string(), z.number()]).optional(),
    })
    .optional(),
  maxContextTokens: z.number().int().positive().optional(),
  maxOutputTokens: z.number().int().positive().optional(),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ providerId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { providerId } = await params;
  if (!isValidUuid(providerId)) {
    return NextResponse.json({ error: 'Invalid providerId' }, { status: 400 });
  }

  try {
    const providerModels = await db.select().from(models).where(eq(models.providerId, providerId));
    return NextResponse.json(providerModels);
  } catch (error) {
    console.error('Error fetching models:', error);
    return NextResponse.json({ error: 'Failed to fetch models' }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ providerId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { providerId } = await params;
  if (!isValidUuid(providerId)) {
    return NextResponse.json({ error: 'Invalid providerId' }, { status: 400 });
  }

  const parsed = await parseJson(request, createModelSchema);
  if ('response' in parsed) return parsed.response;

  try {
    const provider = await db.query.providers.findFirst({ where: eq(providers.id, providerId) });
    if (!provider) {
      return NextResponse.json({ error: 'Provider not found' }, { status: 404 });
    }

    const { modelId, name, capabilities, pricing, maxContextTokens, maxOutputTokens } = parsed.data;
    const [model] = await db
      .insert(models)
      .values({
        providerId,
        modelId,
        name,
        capabilities: capabilities || { chat: true, streaming: true },
        inputPricePerMToken: pricing?.inputPricePerMToken != null ? String(pricing.inputPricePerMToken) : null,
        outputPricePerMToken: pricing?.outputPricePerMToken != null ? String(pricing.outputPricePerMToken) : null,
        maxContextTokens: maxContextTokens ?? 128000,
        maxOutputTokens: maxOutputTokens ?? 4096,
      })
      .returning();

    return NextResponse.json(model, { status: 201 });
  } catch (error) {
    console.error('Error creating model:', error);
    return NextResponse.json({ error: 'Failed to create model' }, { status: 500 });
  }
}
