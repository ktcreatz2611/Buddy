import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { workspaces } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseJson, requireAuth, requireWorkspaceMember } from '@/lib/api/auth-guard';

const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).nullable().optional(),
});

export async function GET(req: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { workspaceId } = await params;
  const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
  if ('response' in memberCheck) return memberCheck.response;

  try {
    const workspace = await db.query.workspaces.findFirst({
      where: eq(workspaces.id, workspaceId),
    });
    if (!workspace) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    return NextResponse.json({ data: workspace });
  } catch (error) {
    console.error('Error fetching workspace:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { workspaceId } = await params;
  const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
  if ('response' in memberCheck) return memberCheck.response;

  if (memberCheck.member.role !== 'owner') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const parsed = await parseJson(req, updateWorkspaceSchema);
  if ('response' in parsed) return parsed.response;

  try {
    const updates: Partial<typeof workspaces.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.name !== undefined) updates.name = parsed.data.name;
    if (parsed.data.description !== undefined) updates.description = parsed.data.description;

    const [updatedWorkspace] = await db
      .update(workspaces)
      .set(updates)
      .where(eq(workspaces.id, workspaceId))
      .returning();

    if (!updatedWorkspace) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    return NextResponse.json({ data: updatedWorkspace });
  } catch (error) {
    console.error('Error updating workspace:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { workspaceId } = await params;
  const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
  if ('response' in memberCheck) return memberCheck.response;

  if (memberCheck.member.role !== 'owner') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
    return NextResponse.json({ data: { success: true } });
  } catch (error) {
    console.error('Error deleting workspace:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
