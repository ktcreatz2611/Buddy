import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { messages } from '@/lib/db/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { requireAuth, requireMessageAccess } from '@/lib/api/auth-guard';

export async function GET(req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { messageId } = await params;
  const access = await requireMessageAccess(messageId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const siblings = await db.query.messages.findMany({
      where: access.message.parentId
        ? and(
            eq(messages.conversationId, access.message.conversationId),
            eq(messages.parentId, access.message.parentId),
          )
        : and(
            eq(messages.conversationId, access.message.conversationId),
            isNull(messages.parentId),
          ),
    });

    return NextResponse.json({
      data: {
        message: access.message,
        siblings,
      },
    });
  } catch (error) {
    console.error('Error fetching message:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
