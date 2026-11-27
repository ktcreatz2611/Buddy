import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { memories } from '@/lib/db/schema/memories';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { isSecretLike, redactSecrets } from '@/lib/memory/secret-denylist';
import { parseJson, requireAuth, requireMemoryAccess } from '@/lib/api/auth-guard';

const updateMemorySchema = z.object({
  value: z.unknown(),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ memoryId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { memoryId } = await params;
  const access = await requireMemoryAccess(memoryId, authResult.userId);
  if ('response' in access) return access.response;

  return NextResponse.json({ memory: access.memory });
}

async function handleUpdate(request: NextRequest, memoryId: string, userId: string) {
  const access = await requireMemoryAccess(memoryId, userId);
  if ('response' in access) return access.response;

  const parsed = await parseJson(request, updateMemorySchema);
  if ('response' in parsed) return parsed.response;

  if (parsed.data.value === undefined) {
    return NextResponse.json({ error: 'value is required' }, { status: 400 });
  }

  if (isSecretLike(access.memory.key, parsed.data.value)) {
    return NextResponse.json({ error: 'Cannot save memory containing secrets' }, { status: 400 });
  }

  try {
    const cleanValue =
      typeof parsed.data.value === 'string'
        ? redactSecrets(parsed.data.value)
        : JSON.parse(redactSecrets(JSON.stringify(parsed.data.value)));

    const [updated] = await db
      .update(memories)
      .set({ value: cleanValue, updatedAt: new Date() })
      .where(eq(memories.id, memoryId))
      .returning();

    return NextResponse.json({ memory: updated });
  } catch (error) {
    console.error('Error updating memory:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ memoryId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;
  const { memoryId } = await params;
  return handleUpdate(request, memoryId, authResult.userId);
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ memoryId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;
  const { memoryId } = await params;
  return handleUpdate(request, memoryId, authResult.userId);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ memoryId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { memoryId } = await params;
  const access = await requireMemoryAccess(memoryId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    await db.delete(memories).where(eq(memories.id, memoryId));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting memory:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
