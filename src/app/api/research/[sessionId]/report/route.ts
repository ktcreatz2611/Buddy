import { NextRequest, NextResponse } from 'next/server';
import { redis } from '@/lib/redis';
import { generateReport } from '@/lib/research/report-generator';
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

  if (access.researchSession.status !== 'complete') {
    return NextResponse.json(
      { error: 'Report is not ready yet', status: access.researchSession.status },
      { status: 400 },
    );
  }

  try {
    try {
      const cached = await redis.get(`research:report:${sessionId}`);
      if (cached) {
        return NextResponse.json(JSON.parse(cached));
      }
    } catch {
      // Fall back to DB report generation
    }

    const report = await generateReport(sessionId);
    try {
      await redis.set(`research:report:${sessionId}`, JSON.stringify(report), 'EX', 60 * 60 * 24 * 30);
    } catch {
      // Non-fatal cache write error
    }

    return NextResponse.json(report);
  } catch (err) {
    console.error('[GET /api/research/[sessionId]/report] Error:', err);
    return NextResponse.json({ error: 'Failed to load research report' }, { status: 500 });
  }
}
