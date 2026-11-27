import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { credentials, providers } from '@/lib/db/schema';
import { eq, and } from 'drizzle-orm';
import { z } from 'zod';
import { encryptApiKey } from '@/lib/security/encryption';
import { isValidUuid, parseJson, requireAuth, requireWorkspaceMember } from '@/lib/api/auth-guard';
import { logAuditEvent } from '@/lib/usage/audit-logger';

const createCredentialSchema = z.object({
  apiKey: z.string().trim().min(1).max(500),
  label: z.string().trim().max(100).optional(),
  workspaceId: z.string().uuid(),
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

  const { searchParams } = new URL(request.url);
  const workspaceId = searchParams.get('workspaceId');
  if (!workspaceId) {
    return NextResponse.json({ error: 'workspaceId is required' }, { status: 400 });
  }

  const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
  if ('response' in memberCheck) return memberCheck.response;

  try {
    const creds = await db
      .select({
        id: credentials.id,
        label: credentials.label,
        createdAt: credentials.createdAt,
        updatedAt: credentials.updatedAt,
      })
      .from(credentials)
      .where(and(eq(credentials.providerId, providerId), eq(credentials.workspaceId, workspaceId)));

    return NextResponse.json(creds);
  } catch (error) {
    console.error('Error fetching credentials:', error);
    return NextResponse.json({ error: 'Failed to fetch credentials' }, { status: 500 });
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

  const parsed = await parseJson(request, createCredentialSchema);
  if ('response' in parsed) return parsed.response;

  const { apiKey, label, workspaceId } = parsed.data;
  const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
  if ('response' in memberCheck) return memberCheck.response;

  try {
    const provider = await db.query.providers.findFirst({ where: eq(providers.id, providerId) });
    if (!provider) {
      return NextResponse.json({ error: 'Provider not found' }, { status: 404 });
    }

    const encryptedKey = encryptApiKey(apiKey);

    const [credential] = await db
      .insert(credentials)
      .values({
        providerId,
        workspaceId,
        label: label || 'Default',
        encryptedApiKey: encryptedKey,
      })
      .returning({
        id: credentials.id,
        label: credentials.label,
        createdAt: credentials.createdAt,
      });

    await logAuditEvent({
      action: 'credential.create',
      userId: authResult.userId,
      workspaceId,
      resourceType: 'credential',
      resourceId: credential.id,
      metadata: { providerId, providerName: provider.name, label: credential.label },
    });

    return NextResponse.json(credential, { status: 201 });
  } catch (error) {
    console.error('Error creating credential:', error);
    return NextResponse.json({ error: 'Failed to create credential' }, { status: 500 });
  }
}
