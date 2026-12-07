import type { Block } from './extraction.js';

export interface Chunk {
  ordinal: number;
  headingPath: string | null;
  pageFrom: number | null;
  pageTo: number | null;
  controlId: string | null;
  language: 'en' | 'nl';
  text: string;
}

export interface ChunkingOptions {
  /** Preferred chunk size in characters. */
  targetChars?: number;
  /** Hard maximum; longer sections are split at paragraph boundaries. */
  maxChars?: number;
  /**
   * Control identifiers that exist in this framework version. A heading or paragraph that starts
   * with one of them begins a new chunk tagged with that control, so a control is never split
   * from its explanation and never merged with another control.
   */
  knownControlIds?: ReadonlySet<string>;
  /** Detect control identifiers in headings by pattern (for framework documents without a control list). */
  detectControlIds?: boolean;
}

/** Patterns for control identifiers at the start of a heading or paragraph. */
const CONTROL_PREFIX: readonly RegExp[] = [
  /^((?:AC|AT|AU|CA|CM|CP|IA|IR|MA|MP|PE|PL|PM|PS|PT|RA|SA|SC|SI|SR)-\d{1,2}(?:\(\d{1,2}\))?)\b/, // NIST SP 800-53
  /^((?:GV|ID|PR|DE|RS|RC)\.[A-Z]{2}-\d{2})\b/, // NIST CSF 2.0
  /^((?:BIO2?\s+)?\d{1,2}(?:\.\d{1,2}){1,3})(?=\s|$|[.:)])/, // numbered controls (BIO, ISO, CIS)
];

function controlIdAtStart(text: string, options: ChunkingOptions): string | null {
  const t = text.trim().replace(/^\*\*|\*\*$/g, '');
  if (options.knownControlIds && options.knownControlIds.size > 0) {
    const first = t.split(/\s+/)[0]?.replace(/[:.]$/, '') ?? '';
    if (options.knownControlIds.has(first)) return first;
    return null;
  }
  if (!options.detectControlIds) return null;
  for (const re of CONTROL_PREFIX) {
    const m = re.exec(t);
    if (m?.[1]) return m[1].replace(/^BIO2?\s+/, '');
  }
  return null;
}

const NL_MARKERS = new Set(
  'de het een van en is zijn wordt worden niet voor met door op aan bij moet moeten dat deze die ook als of'.split(
    ' ',
  ),
);
const EN_MARKERS = new Set(
  'the and is are be to of for with by on at must should that this these or as not an'.split(' '),
);

export function detectLanguage(text: string): 'en' | 'nl' {
  let nl = 0;
  let en = 0;
  for (const w of text
    .toLowerCase()
    .split(/[^a-zà-ÿ]+/)
    .slice(0, 400)) {
    if (NL_MARKERS.has(w)) nl++;
    if (EN_MARKERS.has(w)) en++;
  }
  return nl > en ? 'nl' : 'en';
}

/**
 * Structure-aware chunking: chunks follow the heading hierarchy, keep page ranges, and keep
 * control identifiers together with their explanation. Sections larger than `maxChars` are split
 * at paragraph boundaries; small adjacent paragraphs under the same heading are combined up to
 * `targetChars`.
 */
export function chunkBlocks(blocks: readonly Block[], options: ChunkingOptions = {}): Chunk[] {
  const targetChars = options.targetChars ?? 1800;
  const maxChars = options.maxChars ?? 3200;
  const controlMode = (options.knownControlIds?.size ?? 0) > 0;
  const language = detectLanguage(
    blocks
      .map((b) => b.text)
      .join(' ')
      .slice(0, 20_000),
  );
  const chunks: Chunk[] = [];
  const headings: { level: number; text: string }[] = [];

  interface Open {
    parts: string[];
    chars: number;
    pageFrom: number | null;
    pageTo: number | null;
    controlId: string | null;
    headingPath: string | null;
  }
  const state: { open: Open | null } = { open: null };

  const headingPath = () => (headings.length ? headings.map((h) => h.text).join(' > ') : null);
  const flush = () => {
    const o = state.open;
    state.open = null;
    if (!o || o.parts.length === 0) return;
    chunks.push({
      ordinal: chunks.length,
      headingPath: o.headingPath,
      pageFrom: o.pageFrom,
      pageTo: o.pageTo,
      controlId: o.controlId,
      language,
      text: o.parts.join('\n\n').trim(),
    });
  };
  const open = (controlId: string | null, page: number | null): Open => {
    const o: Open = {
      parts: [],
      chars: 0,
      pageFrom: page,
      pageTo: page,
      controlId,
      headingPath: headingPath(),
    };
    state.open = o;
    return o;
  };
  const append = (o: Open, text: string, page: number | null) => {
    o.parts.push(text);
    o.chars += text.length + 2;
    if (page !== null) {
      o.pageFrom ??= page;
      o.pageTo = page;
    }
  };

  for (const block of blocks) {
    if (block.kind === 'heading') {
      flush();
      while (headings.length && headings[headings.length - 1]!.level >= block.level) headings.pop();
      headings.push({ level: block.level, text: block.text });
      open(controlIdAtStart(block.text, options), block.page);
      continue;
    }
    const paragraphControl = controlIdAtStart(block.text, options);
    let o = state.open;
    if (paragraphControl && o && o.controlId !== paragraphControl && o.parts.length > 0) {
      flush();
      o = null;
    }
    if (!o) o = open(paragraphControl ?? null, block.page);
    else if (paragraphControl && !o.controlId) o.controlId = paragraphControl;

    // Split oversized sections at paragraph boundaries; keep the control tag on continuations.
    if (o.chars > 0 && o.chars + block.text.length > maxChars) {
      const control = o.controlId;
      flush();
      o = open(control, block.page);
    }
    if (block.text.length > maxChars) {
      for (let i = 0; i < block.text.length; i += maxChars) {
        if (i > 0) {
          const control = o.controlId;
          flush();
          o = open(control, block.page);
        }
        append(o, block.text.slice(i, i + maxChars), block.page);
      }
    } else {
      append(o, block.text, block.page);
    }
    // In control mode a chunk always ends at the next control/heading, never by size alone.
    if (!controlMode && !o.controlId && o.chars >= targetChars) flush();
  }
  flush();
  return chunks;
}

/** Text used for embedding: heading context helps retrieval of short sections. */
export function embeddingText(chunk: Pick<Chunk, 'headingPath' | 'controlId' | 'text'>): string {
  return [chunk.controlId, chunk.headingPath, chunk.text].filter(Boolean).join('\n').slice(0, 8000);
}
