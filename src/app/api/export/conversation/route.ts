import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { exportToMarkdown } from '@/lib/exports/markdown-exporter';
import { exportToJSON } from '@/lib/exports/json-exporter';
import { exportToHTML } from '@/lib/exports/html-exporter';
import { parseJson, requireAuth, requireConversationAccess } from '@/lib/api/auth-guard';
import { getActiveBranchMessages } from '@/lib/chat/message-tree';
import { logAuditEvent } from '@/lib/usage/audit-logger';

const exportConversationSchema = z.object({
  conversationId: z.string().uuid(),
  format: z.enum(['markdown', 'json', 'html']),
  includeTimestamps: z.boolean().optional().default(true),
  includeModelInfo: z.boolean().optional().default(true),
});

export async function POST(req: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(req, exportConversationSchema);
  if ('response' in parsed) return parsed.response;

  const { conversationId, format, includeTimestamps, includeModelInfo } = parsed.data;
  const access = await requireConversationAccess(conversationId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const activeMessages = await getActiveBranchMessages(conversationId, access.conversation.activeLeafId);
    const exportMessages = activeMessages.map((m) => ({
      role: m.role,
      content: m.content,
      createdAt: m.createdAt,
      modelInfo: m.modelId ?? undefined,
    }));

    const options = {
      title: access.conversation.title || 'Conversation Export',
      includeTimestamps,
      includeModelInfo,
    };

    let content = '';
    let contentType = '';
    let extension = '';

    if (format === 'markdown') {
      content = exportToMarkdown(exportMessages, options);
      contentType = 'text/markdown; charset=utf-8';
      extension = 'md';
    } else if (format === 'json') {
      content = exportToJSON(exportMessages, options);
      contentType = 'application/json; charset=utf-8';
      extension = 'json';
    } else {
      content = exportToHTML(exportMessages, options);
      contentType = 'text/html; charset=utf-8';
      extension = 'html';
    }

    await logAuditEvent({
      action: 'export.conversation',
      userId: authResult.userId,
      workspaceId: access.workspaceId,
      resourceType: 'conversation',
      resourceId: conversationId,
      metadata: { format },
    });

    return new NextResponse(content, {
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="conversation-${conversationId}.${extension}"`,
      },
    });
  } catch (error) {
    console.error('Conversation export failed:', error);
    return NextResponse.json({ error: 'Export failed' }, { status: 500 });
  }
}
