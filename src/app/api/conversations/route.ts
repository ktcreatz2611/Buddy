import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { conversations } from '@/lib/db/schema';
import { eq, desc } from 'drizzle-orm';
import { z } from 'zod';
import { parseJson, requireAuth, requireProjectAccess } from '@/lib/api/auth-guard';

const createConversationSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(1).max(200).optional(),
});

export async function GET(req: Request) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get('projectId');
  if (!projectId) {
    return NextResponse.json({ error: 'projectId is required' }, { status: 400 });
  }

  const access = await requireProjectAccess(projectId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const projectConversations = await db.query.conversations.findMany({
      where: eq(conversations.projectId, projectId),
      orderBy: [desc(conversations.updatedAt)],
    });
    return NextResponse.json({ data: projectConversations });
  } catch (error) {
    console.error('Error listing conversations:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(req, createConversationSchema);
  if ('response' in parsed) return parsed.response;

  const access = await requireProjectAccess(parsed.data.projectId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const [newConversation] = await db
      .insert(conversations)
      .values({
        projectId: parsed.data.projectId,
        title: parsed.data.title || 'New Conversation',
        activeLeafId: null,
      })
      .returning();

    return NextResponse.json({ data: newConversation }, { status: 201 });
  } catch (error) {
    console.error('Error creating conversation:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
