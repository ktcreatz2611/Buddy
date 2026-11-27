import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { claims } from '@/lib/db/schema/research';
import { desc, eq } from 'drizzle-orm';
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
    const sessionClaims = await db.query.claims.findMany({
      where: eq(claims.sessionId, sessionId),
      orderBy: [desc(claims.confidence), desc(claims.updatedAt)],
      with: {
        evidenceLinks: {
          with: {
            evidence: true,
          },
        },
      },
    });

    return NextResponse.json(sessionClaims);
  } catch (err) {
    console.error('[GET /api/research/[sessionId]/claims] Error:', err);
    return NextResponse.json({ error: 'Failed to load claims' }, { status: 500 });
  }
}
