import {
  exportToMarkdown,
  exportResearchToMarkdown,
  type ExportOptions,
  type ExportableMessage,
} from './markdown-exporter';
import type { ResearchReport } from '@/lib/research/report-generator';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHref(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return escapeHtml(parsed.toString());
    }
  } catch {
    // ignore invalid URL
  }
  return '#';
}

function renderInlineMarkdown(escapedLine: string): string {
  let out = escapedLine;
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) => {
    const decodedUrl = url.replace(/&amp;/g, '&');
    return `<a href="${sanitizeHref(decodedUrl)}" rel="noopener noreferrer">${label}</a>`;
  });
  return out;
}

function safeMarkdownToHtml(md: string): string {
  const lines = md.split(/\r?\n/);
  const htmlParts: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    if (rawLine.startsWith('```')) {
      closeList();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLines = [];
      } else {
        inCodeBlock = false;
        htmlParts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(rawLine);
      continue;
    }

    const escaped = escapeHtml(rawLine);

    if (!escaped.trim()) {
      closeList();
      continue;
    }

    if (escaped.startsWith('### ')) {
      closeList();
      htmlParts.push(`<h3>${renderInlineMarkdown(escaped.slice(4))}</h3>`);
    } else if (escaped.startsWith('## ')) {
      closeList();
      htmlParts.push(`<h2>${renderInlineMarkdown(escaped.slice(3))}</h2>`);
    } else if (escaped.startsWith('# ')) {
      closeList();
      htmlParts.push(`<h1>${renderInlineMarkdown(escaped.slice(2))}</h1>`);
    } else if (escaped.startsWith('- ')) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      htmlParts.push(`<li>${renderInlineMarkdown(escaped.slice(2))}</li>`);
    } else if (escaped.startsWith('&gt; ')) {
      closeList();
      htmlParts.push(`<blockquote>${renderInlineMarkdown(escaped.slice(5))}</blockquote>`);
    } else {
      closeList();
      htmlParts.push(`<p>${renderInlineMarkdown(escaped)}</p>`);
    }
  }

  if (inCodeBlock) {
    htmlParts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  closeList();

  return htmlParts.join('\n');
}

function wrapInHtml(title: string, bodyContent: string): string {
  const safeTitle = escapeHtml(title);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:;">
  <title>${safeTitle}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.6;
      color: #e4e4e7;
      background-color: #09090b;
      max-width: 820px;
      margin: 0 auto;
      padding: 2rem;
    }
    pre, code {
      background-color: #18181b;
      border: 1px solid #27272a;
      border-radius: 4px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    code { padding: 0.15rem 0.35rem; }
    pre { padding: 1rem; overflow-x: auto; }
    pre code { border: none; padding: 0; }
    blockquote { border-left: 3px solid #6366f1; margin: 1rem 0; padding-left: 1rem; color: #a1a1aa; }
    a { color: #818cf8; text-decoration: none; }
    a:hover { text-decoration: underline; }
    h1, h2, h3 { color: #f4f4f5; }
    @media print {
      body { color: #000; background-color: #fff; }
      pre, code { background-color: #f4f4f5; border-color: #e4e4e7; }
      a { color: #000; }
    }
  </style>
</head>
<body>
  ${bodyContent}
</body>
</html>`;
}

export function exportToHTML(messages: ExportableMessage[], options?: ExportOptions): string {
  const md = exportToMarkdown(messages, options);
  const body = safeMarkdownToHtml(md);
  return wrapInHtml(options?.title || 'Conversation Export', body);
}

export function exportResearchToHTML(report: Partial<ResearchReport>): string {
  const md = exportResearchToMarkdown(report);
  const body = safeMarkdownToHtml(md);
  return wrapInHtml(report.title || 'Research Report', body);
}
