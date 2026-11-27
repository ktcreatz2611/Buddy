import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { credentials } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { encryptApiKey } from '@/lib/security/encryption';
import { isValidUuid, parseJson, requireAuth, requireWorkspaceMember } from '@/lib/api/auth-guard';
import { logAuditEvent } from '@/lib/usage/audit-logger';

const updateCredentialSchema = z.object({
  label: z.string().trim().min(1).max(100).optional(),
  apiKey: z.string().trim().min(1).max(500).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ providerId: string; credentialId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { providerId, credentialId } = await params;
  if (!isValidUuid(providerId) || !isValidUuid(credentialId)) {
    return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
  }

  const parsed = await parseJson(request, updateCredentialSchema);
  if ('response' in parsed) return parsed.response;

  try {
    const existing = await db.query.credentials.findFirst({
      where: and(eq(credentials.id, credentialId), eq(credentials.providerId, providerId)),
    });
    if (!existing) {
      return NextResponse.json({ error: 'Credential not found' }, { status: 404 });
    }

    const memberCheck = await requireWorkspaceMember(existing.workspaceId, authResult.userId);
    if ('response' in memberCheck) return memberCheck.response;

    const updates: Partial<typeof credentials.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.label !== undefined) updates.label = parsed.data.label;
    if (parsed.data.apiKey) updates.encryptedApiKey = encryptApiKey(parsed.data.apiKey);

    const [updated] = await db
      .update(credentials)
      .set(updates)
      .where(eq(credentials.id, credentialId))
      .returning({
        id: credentials.id,
        label: credentials.label,
        updatedAt: credentials.updatedAt,
      });

    await logAuditEvent({
      action: 'credential.update',
      userId: authResult.userId,
      workspaceId: existing.workspaceId,
      resourceType: 'credential',
      resourceId: credentialId,
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating credential:', error);
    return NextResponse.json({ error: 'Failed to update credential' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ providerId: string; credentialId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { providerId, credentialId } = await params;
  if (!isValidUuid(providerId) || !isValidUuid(credentialId)) {
    return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
  }

  try {
    const existing = await db.query.credentials.findFirst({
      where: and(eq(credentials.id, credentialId), eq(credentials.providerId, providerId)),
    });
    if (!existing) {
      return NextResponse.json({ error: 'Credential not found' }, { status: 404 });
    }

    const memberCheck = await requireWorkspaceMember(existing.workspaceId, authResult.userId);
    if ('response' in memberCheck) return memberCheck.response;

    await db.delete(credentials).where(eq(credentials.id, credentialId));

    await logAuditEvent({
      action: 'credential.delete',
      userId: authResult.userId,
      workspaceId: existing.workspaceId,
      resourceType: 'credential',
      resourceId: credentialId,
    });

    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Error deleting credential:', error);
    return NextResponse.json({ error: 'Failed to delete credential' }, { status: 500 });
  }
}
