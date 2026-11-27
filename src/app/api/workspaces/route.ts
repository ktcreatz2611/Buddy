import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { workspaces, workspaceMembers, projects } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { parseJson, requireAuth } from '@/lib/api/auth-guard';

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional(),
});

export async function GET() {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  try {
    const userWorkspaces = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        description: workspaces.description,
        createdAt: workspaces.createdAt,
        updatedAt: workspaces.updatedAt,
      })
      .from(workspaces)
      .innerJoin(workspaceMembers, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, authResult.userId));

    return NextResponse.json({ data: userWorkspaces });
  } catch (error) {
    console.error('Error listing workspaces:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(req, createWorkspaceSchema);
  if ('response' in parsed) return parsed.response;

  try {
    const { name, description } = parsed.data;
    const baseSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '') || 'ws';
    const slug = `${baseSlug}-${randomUUID().slice(0, 6)}`;

    const newWorkspace = await db.transaction(async (tx) => {
      const [ws] = await tx
        .insert(workspaces)
        .values({
          name,
          slug,
          description: description || null,
        })
        .returning();

      await tx.insert(workspaceMembers).values({
        workspaceId: ws.id,
        userId: authResult.userId,
        role: 'owner',
      });

      await tx.insert(projects).values({
        workspaceId: ws.id,
        name: 'General',
        description: 'Default project',
      });

      return ws;
    });

    return NextResponse.json({ data: newWorkspace }, { status: 201 });
  } catch (error) {
    console.error('Error creating workspace:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
