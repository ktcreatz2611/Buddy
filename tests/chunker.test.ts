import { describe, it, expect } from 'vitest';
import { chunkDocument } from '@/lib/documents/chunker';

describe('Document chunker', () => {
  it('preserves Markdown headings as sectionPath across chunks', () => {
    const md = [
      '# Introduction',
      'Overview paragraph about Buddy architecture and modularity.',
      '## Storage Layer',
      'PostgreSQL with pgvector indexes 384-dimensional embeddings cleanly.',
    ].join('\n');

    const chunks = chunkDocument({ content: md, metadata: {} }, { maxTokens: 64, overlap: 8 });
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].sectionPath).toBe('Introduction');
    expect(chunks[1].sectionPath).toBe('Introduction > Storage Layer');
    expect(chunks[0].chunkIndex).toBe(0);
    expect(chunks[1].chunkIndex).toBe(1);
  });

  it('preserves per-page numbering when document has pages', () => {
    const chunks = chunkDocument(
      {
        content: 'Page 1 content\n\nPage 2 content',
        metadata: {},
        pages: [
          { pageNumber: 1, content: 'First page details.' },
          { pageNumber: 2, content: 'Second page details.' },
        ],
      },
      { maxTokens: 100, overlap: 10 },
    );

    expect(chunks).toHaveLength(2);
    expect(chunks[0].pageNumber).toBe(1);
    expect(chunks[1].pageNumber).toBe(2);
  });

  it('splits large text within bounds without splitting UTF-16 surrogates', () => {
    const emojiBlock = ('Hello 👋 world! '.repeat(40)).trim();
    const chunks = chunkDocument({ content: emojiBlock, metadata: {} }, { maxTokens: 40, overlap: 8 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.length).toBeGreaterThan(0);
      expect(c.tokenCount).toBeGreaterThan(0);
      expect(() => encodeURIComponent(c.content)).not.toThrow();
    }
  });
});
