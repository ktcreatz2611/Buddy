import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { projects } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseJson, requireAuth, requireWorkspaceMember } from '@/lib/api/auth-guard';

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional(),
  systemPrompt: z.string().max(10000).optional(),
});

export async function GET(req: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { workspaceId } = await params;
  const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
  if ('response' in memberCheck) return memberCheck.response;

  try {
    const workspaceProjects = await db.query.projects.findMany({
      where: eq(projects.workspaceId, workspaceId),
    });
    return NextResponse.json({ data: workspaceProjects });
  } catch (error) {
    console.error('Error listing workspace projects:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { workspaceId } = await params;
  const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
  if ('response' in memberCheck) return memberCheck.response;

  const parsed = await parseJson(req, createProjectSchema);
  if ('response' in parsed) return parsed.response;

  try {
    const [newProject] = await db
      .insert(projects)
      .values({
        workspaceId,
        name: parsed.data.name,
        description: parsed.data.description || null,
        systemPrompt: parsed.data.systemPrompt || null,
      })
      .returning();

    return NextResponse.json({ data: newProject }, { status: 201 });
  } catch (error) {
    console.error('Error creating project:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
