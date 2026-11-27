import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { researchSessions, claims, researchQuestions } from '@/lib/db/schema/research';
import { eq } from 'drizzle-orm';
import { redis } from '@/lib/redis';
import { requireAuth, requireResearchAccess } from '@/lib/api/auth-guard';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { sessionId } = await params;
  const access = await requireResearchAccess(sessionId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const [sessionClaims, questions] = await Promise.all([
      db.query.claims.findMany({ where: eq(claims.sessionId, sessionId) }),
      db.query.researchQuestions.findMany({ where: eq(researchQuestions.sessionId, sessionId) }),
    ]);

    return NextResponse.json({
      ...access.researchSession,
      claimCount: sessionClaims.length,
      questions,
    });
  } catch (error) {
    console.error('Error fetching research session:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { sessionId } = await params;
  const access = await requireResearchAccess(sessionId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    await redis.set(`research:cancel:${sessionId}`, '1', 'EX', 3600);
    await db
      .update(researchSessions)
      .set({ status: 'cancelled', completedAt: new Date(), updatedAt: new Date() })
      .where(eq(researchSessions.id, sessionId));
    await redis
      .publish(`research:progress:${sessionId}`, JSON.stringify({ type: 'status', status: 'cancelled' }))
      .catch(() => {});

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error cancelling research session:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
