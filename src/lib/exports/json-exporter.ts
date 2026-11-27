import type { ExportOptions, ExportableMessage } from './markdown-exporter';
import type { ResearchReport } from '@/lib/research/report-generator';

export function exportToJSON(messages: ExportableMessage[], options?: ExportOptions): string {
  const sanitizedMessages = messages.map((m) => ({
    role: m.role,
    content: m.content,
    createdAt: m.createdAt ?? null,
    ...(options?.includeModelInfo && m.modelInfo ? { modelInfo: m.modelInfo } : {}),
  }));

  const exportData = {
    metadata: {
      exportedAt: new Date().toISOString(),
      title: options?.title || 'Conversation Export',
      includeTimestamps: Boolean(options?.includeTimestamps),
      includeModelInfo: Boolean(options?.includeModelInfo),
    },
    messages: sanitizedMessages,
  };
  return JSON.stringify(exportData, null, 2);
}

export function exportResearchToJSON(report: ResearchReport): string {
  const exportData = {
    metadata: {
      exportedAt: new Date().toISOString(),
      type: 'research_report',
    },
    report,
  };
  return JSON.stringify(exportData, null, 2);
}
