import type { ParsedDocument } from './parser';

export interface TextChunk {
  content: string;
  chunkIndex: number;
  pageNumber?: number;
  sectionPath?: string;
  tokenCount: number;
}

/**
 * Splits a parsed document into structure-aware chunks (tracking Markdown headings,
 * CSV/table rows, pages, and enforcing strict token/overlap limits).
 */
export function chunkDocument(
  parsed: ParsedDocument,
  options: { maxTokens?: number; overlap?: number } = {},
): TextChunk[] {
  const rawMax = options.maxTokens ?? 500;
  const maxTokens = Number.isFinite(rawMax) && rawMax >= 32 ? Math.floor(rawMax) : 500;
  const rawOverlap = options.overlap ?? 50;
  const overlap = Number.isFinite(rawOverlap) && rawOverlap >= 0
    ? Math.min(Math.floor(rawOverlap), Math.max(0, maxTokens - 16))
    : 0;

  const maxChars = maxTokens * 4;
  const overlapChars = overlap * 4;
  const chunks: TextChunk[] = [];
  let globalIndex = 0;

  if (parsed.pages && parsed.pages.length > 0) {
    for (const page of parsed.pages) {
      const sections = splitByHeadings(page.content, page.sectionPath);
      for (const sec of sections) {
        const pieces = splitText(sec.text, maxChars, overlapChars);
        for (const text of pieces) {
          chunks.push({
            content: text,
            chunkIndex: globalIndex++,
            pageNumber: page.pageNumber,
            sectionPath: sec.sectionPath,
            tokenCount: Math.ceil(text.length / 4),
          });
        }
      }
    }
    return chunks;
  }

  const sections = splitByHeadings(parsed.content);
  for (const sec of sections) {
    const pieces = splitText(sec.text, maxChars, overlapChars);
    for (const text of pieces) {
      chunks.push({
        content: text,
        chunkIndex: globalIndex++,
        sectionPath: sec.sectionPath,
        tokenCount: Math.ceil(text.length / 4),
      });
    }
  }

  return chunks;
}

function splitByHeadings(
  text: string,
  baseSection?: string,
): Array<{ sectionPath?: string; text: string }> {
  if (!text || !text.trim()) return [];

  const lines = text.split(/\r?\n/);
  const sections: Array<{ sectionPath?: string; text: string }> = [];
  const headingStack: Array<{ level: number; title: string }> = [];
  let buffer: string[] = [];

  const currentPath = () => {
    const titles = headingStack.map((h) => h.title);
    if (baseSection) titles.unshift(baseSection);
    return titles.length > 0 ? titles.join(' > ') : undefined;
  };

  for (const line of lines) {
    const headingMatch = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      const flushed = buffer.join('\n').trim();
      if (flushed) {
        sections.push({ sectionPath: currentPath(), text: flushed });
      }
      buffer = [line];
      const level = headingMatch[1].length;
      const title = headingMatch[2];
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, title });
    } else {
      buffer.push(line);
    }
  }

  const tail = buffer.join('\n').trim();
  if (tail) {
    sections.push({ sectionPath: currentPath(), text: tail });
  }

  return sections;
}

function safeTailSlice(text: string, maxChars: number): string {
  if (maxChars <= 0 || !text) return '';
  if (text.length <= maxChars) return text;
  let start = text.length - maxChars;
  // Avoid splitting UTF-16 surrogate pairs
  const code = text.charCodeAt(start);
  if (code >= 0xdc00 && code <= 0xdfff && start + 1 < text.length) {
    start += 1;
  }
  // Prefer snapping forward to a word boundary
  const nextSpace = text.indexOf(' ', start);
  if (nextSpace !== -1 && nextSpace - start < Math.min(40, maxChars / 2)) {
    start = nextSpace + 1;
  }
  return text.slice(start).trim();
}

function splitOversizedSegment(segment: string, maxChars: number, overlapChars: number): string[] {
  const result: string[] = [];

  // Try line-by-line (handles CSV/tables cleanly) then sentence/char boundaries
  const lines = segment.split('\n');
  if (lines.length > 1 && lines.every((l) => l.length <= maxChars)) {
    let cur = '';
    for (const line of lines) {
      const next = cur ? `${cur}\n${line}` : line;
      if (next.length > maxChars && cur) {
        result.push(cur.trim());
        const overlap = safeTailSlice(cur, overlapChars);
        cur = overlap && overlap.length + 1 + line.length <= maxChars ? `${overlap}\n${line}` : line;
      } else {
        cur = next;
      }
    }
    if (cur.trim()) result.push(cur.trim());
    return result;
  }

  let cursor = 0;
  while (cursor < segment.length) {
    let end = Math.min(segment.length, cursor + maxChars);
    if (end < segment.length) {
      // Avoid breaking surrogate pair
      const code = segment.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) {
        end -= 1;
      }
      const spaceIdx = segment.lastIndexOf(' ', end);
      if (spaceIdx > cursor + Math.floor(maxChars * 0.5)) {
        end = spaceIdx;
      }
    }
    const piece = segment.slice(cursor, end).trim();
    if (piece) result.push(piece);
    if (end >= segment.length) break;
    cursor = Math.max(cursor + 1, end - Math.min(overlapChars, Math.floor(maxChars / 2)));
  }
  return result;
}

function splitText(text: string, maxChars: number, overlapChars: number): string[] {
  if (!text || !text.trim()) return [];

  const paragraphs = text.split(/\n{2,}/);
  const chunks: string[] = [];
  let currentChunk = '';

  for (const rawPara of paragraphs) {
    const para = rawPara.trim();
    if (!para) continue;

    if (para.length > maxChars) {
      if (currentChunk.trim()) {
        chunks.push(currentChunk.trim());
        currentChunk = '';
      }
      chunks.push(...splitOversizedSegment(para, maxChars, overlapChars));
      continue;
    }

    const candidate = currentChunk ? `${currentChunk}\n\n${para}` : para;
    if (candidate.length > maxChars && currentChunk.trim()) {
      const trimmedCurrent = currentChunk.trim();
      chunks.push(trimmedCurrent);
      const overlap = safeTailSlice(trimmedCurrent, overlapChars);
      if (overlap && overlap.length + 2 + para.length <= maxChars) {
        currentChunk = `${overlap}\n\n${para}`;
      } else {
        currentChunk = para;
      }
    } else {
      currentChunk = candidate;
    }
  }

  if (currentChunk.trim()) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}
