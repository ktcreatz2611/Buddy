import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { providers, credentials } from '@/lib/db/schema';
import { eq, and } from 'drizzle-orm';
import { z } from 'zod';
import { decryptApiKey } from '@/lib/security/encryption';
import { resolveProviderAdapter } from '@/lib/providers';
import '@/lib/providers';
import { isValidUuid, parseJson, requireAuth, requireWorkspaceMember } from '@/lib/api/auth-guard';

const healthSchema = z.object({
  workspaceId: z.string().uuid(),
});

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

  const parsed = await parseJson(request, healthSchema);
  if ('response' in parsed) return parsed.response;

  const memberCheck = await requireWorkspaceMember(parsed.data.workspaceId, authResult.userId);
  if ('response' in memberCheck) return memberCheck.response;

  try {
    const [provider] = await db.select().from(providers).where(eq(providers.id, providerId));
    if (!provider) {
      return NextResponse.json({ error: 'Provider not found' }, { status: 404 });
    }

    const [credential] = await db
      .select()
      .from(credentials)
      .where(
        and(
          eq(credentials.providerId, providerId),
          eq(credentials.workspaceId, parsed.data.workspaceId),
        ),
      )
      .limit(1);

    if (!credential) {
      return NextResponse.json({ error: 'No credentials found for this provider in this workspace' }, { status: 404 });
    }

    const apiKey = decryptApiKey(credential.encryptedApiKey);
    const providerService = resolveProviderAdapter(provider);
    const result = await providerService.healthCheck(apiKey);
    return NextResponse.json(result);
  } catch (error) {
    console.error('Error during health check:', error);
    return NextResponse.json({ error: 'Health check failed' }, { status: 500 });
  }
}
