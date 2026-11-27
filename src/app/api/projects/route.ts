import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { projects } from '@/lib/db/schema/projects';
import { eq } from 'drizzle-orm';
import { requireAuth, requireWorkspaceMember } from '@/lib/api/auth-guard';

export async function GET(req: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const workspaceId = req.nextUrl.searchParams.get('workspaceId');
  if (!workspaceId) {
    return NextResponse.json({ error: 'workspaceId is required' }, { status: 400 });
  }

  const memberCheck = await requireWorkspaceMember(workspaceId, authResult.userId);
  if ('response' in memberCheck) return memberCheck.response;

  try {
    const workspaceProjects = await db.query.projects.findMany({
      where: eq(projects.workspaceId, workspaceId),
    });
    return NextResponse.json({ data: workspaceProjects });
  } catch (error) {
    console.error('Error fetching projects:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
