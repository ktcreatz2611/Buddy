import { describe, it, expect } from 'vitest';
import { exportToMarkdown } from '@/lib/exports/markdown-exporter';
import { exportToJSON, exportResearchToJSON } from '@/lib/exports/json-exporter';
import { exportToHTML, exportResearchToHTML } from '@/lib/exports/html-exporter';
import type { ResearchReport } from '@/lib/research/report-generator';

describe('Exporters (Markdown, JSON, Safe HTML)', () => {
  const sampleMessages = [
    {
      role: 'user',
      content: [{ type: 'text' as const, text: 'Hello <script>alert(1)</script>' }],
      createdAt: '2026-01-01T12:00:00.000Z',
    },
    {
      role: 'assistant',
      content: [
        { type: 'text' as const, text: 'Click [bad](javascript:alert(1)) or [ok](https://example.com)' },
        { type: 'code' as const, language: 'ts', code: 'const x = 1;' },
      ],
      modelInfo: 'gpt-4o',
      createdAt: '2026-01-01T12:00:05.000Z',
    },
  ];

  it('flattens structured message blocks cleanly in Markdown export', () => {
    const md = exportToMarkdown(sampleMessages, {
      title: 'Test Chat',
      includeTimestamps: true,
      includeModelInfo: true,
    });
    expect(md).toContain('# Test Chat');
    expect(md).toContain('```ts\nconst x = 1;\n```');
    expect(md).toContain('Model: gpt-4o');
  });

  it('escapes raw HTML tags, blocks javascript: links, and interpolates HTML title properly', () => {
    const html = exportToHTML(sampleMessages, { title: 'My <b>Safe</b> Export' });
    expect(html).not.toContain('${title}');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<title>My &lt;b&gt;Safe&lt;/b&gt; Export</title>');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="https://example.com/"');
    expect(html).toContain('Content-Security-Policy');
  });

  it('exports conversation and research report to valid JSON and HTML', () => {
    const convJson = JSON.parse(exportToJSON(sampleMessages, { title: 'JSON Test' }));
    expect(convJson.metadata.title).toBe('JSON Test');
    expect(convJson.messages).toHaveLength(2);

    const report: ResearchReport = {
      title: 'Batteries Study',
      executiveSummary: 'Summary text',
      researchQuestions: ['Q1'],
      methodology: { agents: ['investigator'], tools: ['web_search'], turns: 4, models: ['gpt-4o'] },
      keyFindings: [{ finding: 'Finding 1', status: 'verified', confidence: '0.9', evidenceCount: 2 }],
      conflictingEvidence: [],
      analysis: 'Detailed analysis',
      limitations: ['Time boxed'],
      conclusion: 'Conclusion text',
      sources: [{ title: 'Source', url: 'https://example.com', retrievedAt: '2026-01-01T00:00:00.000Z' }],
      totalTokensUsed: 1200,
      generatedAt: '2026-01-01T00:00:00.000Z',
    };

    const reportJson = JSON.parse(exportResearchToJSON(report));
    expect(reportJson.report.title).toBe('Batteries Study');

    const reportHtml = exportResearchToHTML(report);
    expect(reportHtml).toContain('Research Report: Batteries Study');
    expect(reportHtml).toContain('Finding 1');
  });
});
