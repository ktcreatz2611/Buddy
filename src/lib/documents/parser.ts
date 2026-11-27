import { Buffer } from 'buffer';
import { fileTypeFromBuffer } from 'file-type';
import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';
import * as xlsx from 'xlsx';

export interface ParsedDocument {
  content: string;
  title?: string;
  pageCount?: number;
  metadata: Record<string, unknown>;
  pages?: Array<{ pageNumber: number; content: string; sectionPath?: string }>;
}

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 5000;
const MAX_ZIP_RATIO = 100;

/**
 * Scans ZIP End-Of-Central-Directory & Central Directory headers without decompressing
 * to reject decompression bombs (too many entries, huge uncompressed size, or extreme ratio).
 */
function assertSafeZipArchive(buffer: Buffer): void {
  // Locate EOCD signature 0x06054b50 from end
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid or corrupted ZIP-based office document');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`Archive exceeds maximum entry count (${MAX_ZIP_ENTRIES})`);
  }

  if (cdOffset + cdSize > buffer.length) {
    throw new Error('Corrupted ZIP central directory');
  }

  let offset = cdOffset;
  let totalUncompressed = 0;
  for (let idx = 0; idx < totalEntries; idx++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      break;
    }
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const fileNameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('Archive uncompressed size exceeds safety limit (potential zip bomb)');
    }
    offset += 46 + fileNameLen + extraLen + commentLen;
  }

  if (buffer.length > 0 && totalUncompressed / buffer.length > MAX_ZIP_RATIO) {
    throw new Error('Archive compression ratio exceeds safety limit (potential zip bomb)');
  }
}

function isLikelyPlainText(buffer: Buffer): boolean {
  const sampleLen = Math.min(buffer.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0) return false;
  }
  return true;
}

/**
 * Parses a document buffer into structured text, per-page chunks, and metadata.
 */
export async function parseDocument(buffer: Buffer, mimeType: string, filename: string): Promise<ParsedDocument> {
  if (buffer.length > MAX_FILE_BYTES) {
    throw new Error('File exceeds 50MB size limit');
  }

  const typeInfo = await fileTypeFromBuffer(buffer);
  const ext = filename.split('.').pop()?.toLowerCase() || '';

  if (typeInfo?.ext === 'pdf' || (mimeType === 'application/pdf' && !typeInfo) || (ext === 'pdf' && typeInfo?.ext === 'pdf')) {
    const pdf = new PDFParse({ data: buffer });
    try {
      const textResult = await pdf.getText();
      const pages = Array.isArray(textResult.pages)
        ? textResult.pages.map((p) => ({
            pageNumber: p.num,
            content: p.text ?? '',
          }))
        : undefined;

      return {
        content: textResult.text ?? '',
        title: filename,
        pageCount: textResult.pages?.length ?? textResult.total,
        metadata: { totalPages: textResult.total },
        pages: pages && pages.length > 0 ? pages : undefined,
      };
    } finally {
      await pdf.destroy().catch(() => {});
    }
  }

  const isDocx =
    ext === 'docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (isDocx) {
    if (typeInfo && typeInfo.ext !== 'docx' && typeInfo.ext !== 'zip') {
      throw new Error(`Invalid DOCX signature (detected ${typeInfo.mime})`);
    }
    assertSafeZipArchive(buffer);
    const result = await mammoth.extractRawText({ buffer });
    return {
      content: result.value,
      title: filename,
      metadata: { messages: result.messages },
    };
  }

  if (ext === 'xlsx' || ext === 'xls' || mimeType.includes('spreadsheetml') || mimeType === 'application/vnd.ms-excel') {
    if ((ext === 'xlsx' || mimeType.includes('spreadsheetml')) && buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
      assertSafeZipArchive(buffer);
    }
    const workbook = xlsx.read(buffer, { type: 'buffer', sheetRows: 5000 });
    let content = '';
    const metadata: Record<string, unknown> = { sheets: workbook.SheetNames };

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const csv = xlsx.utils.sheet_to_csv(sheet);
      content += `\n--- Sheet: ${sheetName} ---\n${csv}`;
    }

    return {
      content: content.trim(),
      title: filename,
      metadata,
    };
  }

  if (ext === 'csv' || mimeType === 'text/csv') {
    if (typeInfo || !isLikelyPlainText(buffer)) {
      throw new Error('Invalid CSV content');
    }
    const rawCsv = buffer.toString('utf8').replace(/^\uFEFF/, '');
    return {
      content: rawCsv,
      title: filename,
      metadata: { format: 'csv' },
    };
  }

  if (typeInfo?.mime.startsWith('image/') || (mimeType.startsWith('image/') && mimeType !== 'image/svg+xml')) {
    return {
      content: `[Image Attachment: ${filename} (${typeInfo?.mime || mimeType})]`,
      title: filename,
      metadata: { originalFilename: filename, type: typeInfo?.mime || mimeType, isImage: true },
    };
  }

  // Only allow plain-text formats (txt, md, json) if magic-byte inspection doesn't detect binary data
  const textExtensions = new Set(['txt', 'md', 'markdown', 'json', 'log', 'yaml', 'yml']);
  if (
    !typeInfo &&
    (mimeType.startsWith('text/') || mimeType === 'application/json' || textExtensions.has(ext)) &&
    isLikelyPlainText(buffer)
  ) {
    return {
      content: buffer.toString('utf8').replace(/^\uFEFF/, ''),
      title: filename,
      metadata: { format: ext || 'text' },
    };
  }

  throw new Error(`Unsupported or mismatched file type: ${typeInfo?.mime || mimeType || ext}`);
}
