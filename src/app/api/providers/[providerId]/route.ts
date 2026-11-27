import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { providers, models } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { isValidUuid, parseJson, requireAuth } from '@/lib/api/auth-guard';
import { validateProviderBaseUrl } from '@/lib/tools/ssrf-guard';

const patchProviderSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  baseUrl: z.string().trim().url().nullable().optional().or(z.literal('')),
  isEnabled: z.boolean().optional(),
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
    const [provider] = await db.select().from(providers).where(eq(providers.id, providerId));
    if (!provider) {
      return NextResponse.json({ error: 'Provider not found' }, { status: 404 });
    }

    const providerModels = await db.select().from(models).where(eq(models.providerId, providerId));
    return NextResponse.json({ ...provider, models: providerModels });
  } catch (error) {
    console.error('Error fetching provider:', error);
    return NextResponse.json({ error: 'Failed to fetch provider' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ providerId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { providerId } = await params;
  if (!isValidUuid(providerId)) {
    return NextResponse.json({ error: 'Invalid providerId' }, { status: 400 });
  }

  const parsed = await parseJson(request, patchProviderSchema);
  if ('response' in parsed) return parsed.response;

  try {
    const [existing] = await db.select().from(providers).where(eq(providers.id, providerId));
    if (!existing) {
      return NextResponse.json({ error: 'Provider not found' }, { status: 404 });
    }

    let nextBaseUrl: string | null | undefined = undefined;
    if (parsed.data.baseUrl !== undefined) {
      nextBaseUrl = parsed.data.baseUrl ? parsed.data.baseUrl.trim() : null;
      if (nextBaseUrl) {
        const check = await validateProviderBaseUrl(nextBaseUrl, existing.type);
        if (!check.allowed) {
          return NextResponse.json({ error: `Invalid baseUrl: ${check.reason}` }, { status: 400 });
        }
      }
    }

    const [updatedProvider] = await db
      .update(providers)
      .set({
        ...(parsed.data.name !== undefined && { name: parsed.data.name }),
        ...(nextBaseUrl !== undefined && { baseUrl: nextBaseUrl }),
        ...(parsed.data.isEnabled !== undefined && { isEnabled: parsed.data.isEnabled }),
        updatedAt: new Date(),
      })
      .where(eq(providers.id, providerId))
      .returning();

    return NextResponse.json(updatedProvider);
  } catch (error) {
    console.error('Error updating provider:', error);
    return NextResponse.json({ error: 'Failed to update provider' }, { status: 500 });
  }
}

export async function DELETE(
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
    const deleted = await db.delete(providers).where(eq(providers.id, providerId)).returning({ id: providers.id });
    if (deleted.length === 0) {
      return NextResponse.json({ error: 'Provider not found' }, { status: 404 });
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Error deleting provider:', error);
    return NextResponse.json({ error: 'Cannot delete provider while referenced by existing records' }, { status: 409 });
  }
}
