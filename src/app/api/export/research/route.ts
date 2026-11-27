import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { exportResearchToMarkdown } from '@/lib/exports/markdown-exporter';
import { exportResearchToJSON } from '@/lib/exports/json-exporter';
import { exportResearchToHTML } from '@/lib/exports/html-exporter';
import { parseJson, requireAuth, requireResearchAccess } from '@/lib/api/auth-guard';
import { generateReport } from '@/lib/research/report-generator';
import { logAuditEvent } from '@/lib/usage/audit-logger';

const exportResearchSchema = z.object({
  sessionId: z.string().uuid(),
  format: z.enum(['markdown', 'json', 'html']),
});

export async function POST(req: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(req, exportResearchSchema);
  if ('response' in parsed) return parsed.response;

  const { sessionId, format } = parsed.data;
  const access = await requireResearchAccess(sessionId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const report = await generateReport(sessionId);

    let content = '';
    let contentType = '';
    let extension = '';

    if (format === 'markdown') {
      content = exportResearchToMarkdown(report);
      contentType = 'text/markdown; charset=utf-8';
      extension = 'md';
    } else if (format === 'json') {
      content = exportResearchToJSON(report);
      contentType = 'application/json; charset=utf-8';
      extension = 'json';
    } else {
      content = exportResearchToHTML(report);
      contentType = 'text/html; charset=utf-8';
      extension = 'html';
    }

    await logAuditEvent({
      action: 'export.research',
      userId: authResult.userId,
      workspaceId: access.workspaceId,
      resourceType: 'research_session',
      resourceId: sessionId,
      metadata: { format },
    });

    return new NextResponse(content, {
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="research-${sessionId}.${extension}"`,
      },
    });
  } catch (error) {
    console.error('Research export failed:', error);
    return NextResponse.json({ error: 'Export failed' }, { status: 500 });
  }
}
