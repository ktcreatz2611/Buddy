import type { MessageContentBlock } from '@/lib/db/schema/messages';
import type { ResearchReport } from '@/lib/research/report-generator';

export interface ExportOptions {
  includeMetadata?: boolean;
  includeTimestamps?: boolean;
  includeModelInfo?: boolean;
  title?: string;
}

export interface ExportableMessage {
  role: string;
  content: string | MessageContentBlock[];
  createdAt?: string | Date;
  modelInfo?: string;
}

function flattenContent(content: string | MessageContentBlock[]): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';

  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      if (block.type === 'text' && typeof block.text === 'string') return block.text;
      if (block.type === 'code' && typeof block.code === 'string') {
        return `\`\`\`${block.language || ''}\n${block.code}\n\`\`\``;
      }
      if (block.type === 'citation') {
        return `> Citation (${block.url || block.sourceId}): ${block.excerpt}`;
      }
      if (block.type === 'tool_call') {
        return `*Tool Call (${block.name}):* \`${JSON.stringify(block.args ?? {})}\``;
      }
      if (block.type === 'tool_result') {
        return `*Tool Result:* \`${JSON.stringify(block.result ?? null)}\``;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n\n');
}

function safeMarkdownUrl(rawUrl?: string): string {
  if (!rawUrl) return '#';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().replace(/[()]/g, encodeURIComponent);
    }
  } catch {
    // invalid URL
  }
  return '#';
}

export function exportToMarkdown(messages: ExportableMessage[], options?: ExportOptions): string {
  const title = options?.title || 'Conversation Export';
  let md = `# ${title}\n\n`;

  for (const msg of messages) {
    if (options?.includeTimestamps && msg.createdAt) {
      const d = new Date(msg.createdAt);
      if (!Number.isNaN(d.getTime())) {
        md += `*${d.toISOString()}*\n`;
      }
    }
    md += `**${msg.role}**:\n${flattenContent(msg.content)}\n\n`;
    if (options?.includeModelInfo && msg.modelInfo) {
      md += `> Model: ${msg.modelInfo}\n\n`;
    }
  }
  return md;
}

export function exportResearchToMarkdown(report: Partial<ResearchReport> & { summary?: string; findings?: string[] }): string {
  let md = `# Research Report: ${report.title || 'Untitled'}\n\n`;

  const summary = report.executiveSummary || report.summary;
  if (summary) {
    md += `## Executive Summary\n${summary}\n\n`;
  }

  if (report.researchQuestions && report.researchQuestions.length > 0) {
    md += `## Research Questions\n`;
    for (const q of report.researchQuestions) {
      md += `- ${q}\n`;
    }
    md += `\n`;
  }

  if (report.keyFindings && report.keyFindings.length > 0) {
    md += `## Key Findings\n`;
    for (const item of report.keyFindings) {
      md += `- **[${item.status?.toUpperCase() || 'CLAIM'}]** ${item.finding} (confidence: ${item.confidence}, sources: ${item.evidenceCount})\n`;
    }
    md += `\n`;
  } else if (report.findings && report.findings.length > 0) {
    md += `## Key Findings\n`;
    for (const finding of report.findings) {
      md += `- ${finding}\n`;
    }
    md += `\n`;
  }

  if (report.conflictingEvidence && report.conflictingEvidence.length > 0) {
    md += `## Conflicting Evidence\n`;
    for (const conflict of report.conflictingEvidence) {
      md += `### ${conflict.claim}\n`;
      md += `- Supporting: ${conflict.supporting.join('; ') || 'None'}\n`;
      md += `- Refuting: ${conflict.refuting.join('; ') || 'None'}\n\n`;
    }
  }

  if (report.analysis) {
    md += `## Analysis\n${report.analysis}\n\n`;
  }

  if (report.conclusion) {
    md += `## Conclusion\n${report.conclusion}\n\n`;
  }

  if (report.sources && report.sources.length > 0) {
    md += `## Sources\n`;
    for (const source of report.sources) {
      const label = (source.title || source.url || 'Source').replace(/[\[\]]/g, '');
      md += `- [${label}](${safeMarkdownUrl(source.url)})\n`;
    }
  }
  return md;
}
