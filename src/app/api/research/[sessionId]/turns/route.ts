import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { agentTurns } from '@/lib/db/schema/research';
import { asc, eq } from 'drizzle-orm';
import { requireAuth, requireResearchAccess } from '@/lib/api/auth-guard';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const authRes = await requireAuth();
  if ('response' in authRes) return authRes.response;

  const { sessionId } = await params;
  const access = await requireResearchAccess(sessionId, authRes.userId);
  if ('response' in access) return access.response;

  try {
    const turns = await db.query.agentTurns.findMany({
      where: eq(agentTurns.sessionId, sessionId),
      orderBy: [asc(agentTurns.createdAt)],
    });

    return NextResponse.json(turns);
  } catch (err) {
    console.error('[GET /api/research/[sessionId]/turns] Error:', err);
    return NextResponse.json({ error: 'Failed to load agent turns' }, { status: 500 });
  }
}
