import { extname } from 'node:path';

/**
 * Format-independent representation of an extracted document: an ordered list of headings and
 * text blocks with page numbers where the format has pages. Chunking works on this structure so
 * headings, page references and control identifiers survive extraction.
 */
export type Block =
  | { kind: 'heading'; level: number; text: string; page: number | null }
  | { kind: 'text'; text: string; page: number | null };

export interface ExtractedDocument {
  format: 'pdf' | 'docx' | 'markdown' | 'text' | 'json' | 'html';
  title: string | null;
  blocks: Block[];
  pageCount: number | null;
  metadata: Record<string, unknown>;
}

export class UnsupportedDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedDocumentError';
  }
}

export const MEDIA_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.html': 'text/html',
  '.htm': 'text/html',
};

export function mediaTypeFor(fileName: string): string | null {
  return MEDIA_TYPES[extname(fileName).toLowerCase()] ?? null;
}

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Unicode normalisation, control character removal, PDF de-hyphenation and whitespace cleanup. */
export function normaliseText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHARS, '')
    .replace(/\u00A0/g, ' ')
    .replace(/([a-z])-\n([a-z])/g, '$1$2')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Parses Markdown into heading/text blocks (fenced code stays inside text blocks). */
export function markdownToBlocks(
  markdown: string,
  page: number | null = null,
): { title: string | null; blocks: Block[] } {
  const blocks: Block[] = [];
  let title: string | null = null;
  let buffer: string[] = [];
  let inFence = false;
  const flush = () => {
    const text = buffer.join('\n').trim();
    // Paragraphs are flushed on blank lines outside code fences, so a fenced block stays whole.
    if (text) blocks.push({ kind: 'text', text, page });
    buffer = [];
  };
  for (const line of normaliseText(markdown).split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const heading = !inFence ? /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (heading) {
      flush();
      const level = heading[1]!.length;
      const text = heading[2]!.replace(/\*\*/g, '').trim();
      if (level === 1 && title === null) title = text;
      blocks.push({ kind: 'heading', level, text, page });
      continue;
    }
    if (!inFence && line.trim() === '') {
      flush();
      continue;
    }
    buffer.push(line);
  }
  flush();
  return { title, blocks };
}

/**
 * Heuristic heading detection for PDF text, which has no structural markup: numbered headings
 * ("4.2 Access control", "Hoofdstuk 3"), and short title-like lines without final punctuation.
 */
const NUMBERED_HEADING =
  /^(?:(?:chapter|hoofdstuk|section|paragraaf|bijlage|annex|appendix)\s+)?(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+([A-ZÀ-Ý][^.!?:]{2,100})$/i;

function pdfPageToBlocks(pageText: string, page: number): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    const text = paragraph.join(' ').replace(/\s+/g, ' ').trim();
    if (text) blocks.push({ kind: 'text', text, page });
    paragraph = [];
  };
  for (const raw of normaliseText(pageText).split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const numbered = NUMBERED_HEADING.exec(line);
    if (numbered && line.length <= 110) {
      flush();
      const level = Math.min(numbered[1]!.split('.').length + 1, 6);
      blocks.push({ kind: 'heading', level, text: line, page });
      continue;
    }
    paragraph.push(line);
    // A line ending a sentence closes the paragraph when the next line starts a new thought.
    if (/[.:;]$/.test(line) && line.length < 60) flush();
  }
  flush();
  return blocks;
}

function htmlTitle(html: string): string | null {
  const m =
    /<title[^>]*>([^<]{1,300})<\/title>/i.exec(html) ??
    /<h1[^>]*>([\s\S]{1,300}?)<\/h1>/i.exec(html);
  return m?.[1]
    ? m[1]
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim() || null
    : null;
}

/** Converts HTML to Markdown after removing non-content elements. */
export async function htmlToMarkdown(html: string): Promise<string> {
  const { NodeHtmlMarkdown } = await import('node-html-markdown');
  const cleaned = html
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const main =
    /<main[\s\S]*?<\/main>/i.exec(cleaned)?.[0] ??
    /<article[\s\S]*?<\/article>/i.exec(cleaned)?.[0] ??
    cleaned;
  return NodeHtmlMarkdown.translate(main, {
    keepDataImages: false,
    useLinkReferenceDefinitions: false,
  });
}

function jsonToMarkdown(value: unknown, fileTitle: string): string {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return [
      `# ${fileTitle}`,
      ...Object.entries(value as Record<string, unknown>).map(
        ([key, v]) =>
          `## ${key}\n\n\`\`\`json\n${JSON.stringify(v, null, 2).slice(0, 20_000)}\n\`\`\``,
      ),
    ].join('\n\n');
  }
  if (Array.isArray(value)) {
    return [
      `# ${fileTitle}`,
      ...value.slice(0, 2000).map((item, i) => {
        const name =
          item && typeof item === 'object'
            ? String(
                (item as Record<string, unknown>)['displayName'] ??
                  (item as Record<string, unknown>)['name'] ??
                  (item as Record<string, unknown>)['id'] ??
                  `Item ${i + 1}`,
              )
            : `Item ${i + 1}`;
        return `## ${name}\n\n\`\`\`json\n${JSON.stringify(item, null, 2).slice(0, 20_000)}\n\`\`\``;
      }),
    ].join('\n\n');
  }
  return `# ${fileTitle}\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
}

/** Extracts structured content from a supported document. Throws UnsupportedDocumentError otherwise. */
export async function extractDocument(
  data: Uint8Array,
  fileName: string,
): Promise<ExtractedDocument> {
  const ext = extname(fileName).toLowerCase();
  const baseTitle = fileName.replace(/\.[^.]+$/, '');
  switch (ext) {
    case '.pdf': {
      const { extractText, getDocumentProxy, getMeta } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(data));
      const { totalPages, text } = await extractText(pdf, { mergePages: false });
      let info: Record<string, unknown> = {};
      try {
        info = ((await getMeta(pdf)).info ?? {}) as unknown as Record<string, unknown>;
      } catch {
        // Metadata is optional.
      }
      const blocks = text.flatMap((pageText, i) => pdfPageToBlocks(pageText, i + 1));
      if (blocks.length === 0)
        throw new UnsupportedDocumentError(
          'The PDF contains no extractable text (scanned documents need OCR, which is not supported)',
        );
      const title =
        typeof info['Title'] === 'string' && info['Title'].trim() ? info['Title'].trim() : null;
      return {
        format: 'pdf',
        title,
        blocks,
        pageCount: totalPages,
        metadata: {
          ...(typeof info['Author'] === 'string' ? { author: info['Author'] } : {}),
          ...(typeof info['CreationDate'] === 'string'
            ? { creationDate: info['CreationDate'] }
            : {}),
          ...(typeof info['ModDate'] === 'string' ? { modificationDate: info['ModDate'] } : {}),
        },
      };
    }
    case '.docx': {
      const mammoth = (await import('mammoth')).default;
      const { value: html } = await mammoth.convertToHtml({ buffer: Buffer.from(data) });
      const { title, blocks } = markdownToBlocks(await htmlToMarkdown(html));
      return { format: 'docx', title, blocks, pageCount: null, metadata: {} };
    }
    case '.html':
    case '.htm': {
      const html = new TextDecoder('utf-8').decode(data);
      const { title, blocks } = markdownToBlocks(await htmlToMarkdown(html));
      return {
        format: 'html',
        title: htmlTitle(html) ?? title,
        blocks,
        pageCount: null,
        metadata: {},
      };
    }
    case '.md':
    case '.markdown':
    case '.txt': {
      const text = decodeUtf8(data);
      const { title, blocks } = markdownToBlocks(text);
      return {
        format: ext === '.txt' ? 'text' : 'markdown',
        title,
        blocks,
        pageCount: null,
        metadata: {},
      };
    }
    case '.json': {
      const text = decodeUtf8(data);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new UnsupportedDocumentError('The JSON document is not valid JSON');
      }
      const { blocks } = markdownToBlocks(jsonToMarkdown(parsed, baseTitle));
      return { format: 'json', title: baseTitle, blocks, pageCount: null, metadata: {} };
    }
    default:
      throw new UnsupportedDocumentError(`Unsupported document type "${ext || 'unknown'}"`);
  }
}

function decodeUtf8(data: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^\uFEFF/, '');
  } catch {
    throw new UnsupportedDocumentError('The document is not valid UTF-8 text');
  }
}
