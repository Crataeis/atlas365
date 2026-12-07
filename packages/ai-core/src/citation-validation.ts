/**
 * Post-generation validation of an answer against the evidence that was actually retrieved.
 *
 *  - Citation markers ([n]) must reference a retrieved source; others are removed.
 *  - Links must point to a retrieved source, to a URL contained in retrieved content, or to a URL
 *    the user supplied; others are removed (the model cannot introduce new URLs).
 *  - Framework control identifiers (NIST, CIS, BIO, ISO) are checked against retrieved content and
 *    reported when unverified. They are not removed, but flagged to the user.
 *  - Statement coverage (cited vs. uncited statements) is measured.
 *
 * Code blocks and inline code are never modified.
 */

export interface Segment {
  kind: 'prose' | 'code';
  text: string;
}

/** Splits Markdown into prose and code (fenced blocks and inline code spans). */
export function splitProseAndCode(markdown: string): Segment[] {
  const segments: Segment[] = [];
  const fence = /(^|\n)(```|~~~)[^\n]*\n[\s\S]*?(\n\2[^\n]*(?=\n|$)|$)/g;
  let last = 0;
  const pushProse = (text: string) => {
    const inline = /`[^`\n]+`/g;
    let l = 0;
    for (const m of text.matchAll(inline)) {
      if (m.index! > l) segments.push({ kind: 'prose', text: text.slice(l, m.index) });
      segments.push({ kind: 'code', text: m[0] });
      l = m.index! + m[0].length;
    }
    if (l < text.length) segments.push({ kind: 'prose', text: text.slice(l) });
  };
  for (const m of markdown.matchAll(fence)) {
    const start = m.index! + (m[1] ? m[1].length : 0);
    if (start > last) pushProse(markdown.slice(last, start));
    const end = m.index! + m[0].length;
    segments.push({ kind: 'code', text: markdown.slice(start, end) });
    last = end;
  }
  if (last < markdown.length) pushProse(markdown.slice(last));
  return segments;
}

/** Normalises a URL for comparison: lower-case host, no www, no locale segment, no query/hash. */
export function normalizeUrl(raw: string): string | null {
  try {
    const u = new URL(raw.replace(/[).,;:!?\]]+$/, ''));
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname
      .replace(/^\/[a-z]{2}-[a-z]{2}(?=\/)/i, '')
      .replace(/\/+$/, '')
      .toLowerCase();
    return `${host}${path}`;
  } catch {
    return null;
  }
}

const URL_IN_TEXT = /https?:\/\/[^\s<>()"'`\]]+/g;

export function extractUrls(text: string): string[] {
  return [...text.matchAll(URL_IN_TEXT)].map((m) => m[0].replace(/[).,;:!?]+$/, ''));
}

export const CONTROL_ID_PATTERNS: readonly { framework: string; pattern: RegExp }[] = [
  {
    framework: 'NIST SP 800-53',
    pattern:
      /\b(?:AC|AT|AU|CA|CM|CP|IA|IR|MA|MP|PE|PL|PM|PS|PT|RA|SA|SC|SI|SR)-\d{1,2}(?:\s?\(\d{1,2}\))?(?![\d-])/g,
  },
  { framework: 'NIST CSF', pattern: /\b(?:GV|ID|PR|DE|RS|RC)\.[A-Z]{2}-\d{2}\b/g },
  {
    framework: 'CIS',
    pattern:
      /\bCIS(?:\s+(?:Control|Safeguard|Benchmark|recommendation|controle))?\s+v?\d{1,2}(?:\.\d{1,2}){1,3}\b/gi,
  },
  {
    framework: 'BIO',
    pattern: /\bBIO2?\s*(?:control|maatregel|controle)?\s*\d{1,2}(?:\.\d{1,2}){1,3}\b/gi,
  },
  {
    framework: 'ISO/IEC 27001/27002',
    pattern:
      /\bISO(?:\/IEC)?\s*2700[12](?::20\d\d)?[,\s]*(?:Annex\s*)?A?\.?\d{1,2}(?:\.\d{1,2}){1,2}\b/gi,
  },
];

function normalizeId(id: string): string {
  return id.replace(/\s+/g, '').toLowerCase();
}

/** The identifier without its framework prefix: "BIO2 8.5" → "8.5", "CIS 1.1.4" → "1.1.4". */
export function bareControlId(id: string): string {
  const m =
    /([A-Z]{2}-\d{1,2}(?:\s?\(\d{1,2}\))?|[A-Z]{2}\.[A-Z]{2}-\d{2}|\d{1,2}(?:\.\d{1,2}){1,3})\s*$/i.exec(
      id.trim(),
    );
  return normalizeId(m?.[1] ?? id);
}

export interface ValidationInput {
  answer: string;
  /** Indices of sources that were provided to the model. */
  validIndices: ReadonlySet<number>;
  /** URLs of retrieved sources plus URLs found in retrieved content and in user input. */
  allowedUrls: readonly string[];
  /** Concatenated retrieved content, used to verify control identifiers. */
  evidenceText: string;
  /** Control identifiers of retrieved framework evidence (e.g. "AC-2", "8.5"). */
  knownControlIds?: readonly string[];
}

export interface ValidationResult {
  content: string;
  citedIndices: Set<number>;
  validMarkerCount: number;
  invalidMarkers: string[];
  removedLinks: string[];
  unverifiedControlIds: string[];
  citedStatements: number;
  uncitedStatements: number;
}

const MARKER = /\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\](?!\()/g;
const MD_LINK = /(!?)\[([^\]\n]{0,300})\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g;
const AUTOLINK = /<(https?:\/\/[^\s>]+)>/g;

export function validateAnswer(input: ValidationInput): ValidationResult {
  const allowed = new Set(input.allowedUrls.map(normalizeUrl).filter((u): u is string => !!u));
  const isAllowed = (url: string) => {
    const n = normalizeUrl(url);
    return n !== null && allowed.has(n);
  };
  const citedIndices = new Set<number>();
  const invalidMarkers: string[] = [];
  const removedLinks: string[] = [];
  let validMarkerCount = 0;

  const processProse = (text: string): string => {
    // 1. Links
    let out = text.replace(MD_LINK, (whole, bang: string, label: string, url: string) => {
      if (isAllowed(url)) return whole;
      removedLinks.push(url);
      return bang ? `${label}` : label;
    });
    out = out.replace(AUTOLINK, (whole, url: string) => {
      if (isAllowed(url)) return whole;
      removedLinks.push(url);
      return '[unverified link removed]';
    });
    // Bare URLs that are not part of an (allowed) Markdown link.
    out = out.replace(
      /(\]\()?(https?:\/\/[^\s<>()"'`\]]+)/g,
      (whole, prefix: string | undefined, url: string) => {
        if (prefix) return whole;
        const clean = url.replace(/[).,;:!?]+$/, '');
        const trailing = url.slice(clean.length);
        if (isAllowed(clean)) return whole;
        removedLinks.push(clean);
        return `[unverified link removed]${trailing}`;
      },
    );
    // 2. Citation markers
    out = out.replace(MARKER, (_whole, list: string) => {
      const nums = list.split(/\s*[,;]\s*/).map((n) => Number(n));
      const kept: number[] = [];
      for (const n of nums) {
        if (input.validIndices.has(n)) {
          kept.push(n);
          citedIndices.add(n);
          validMarkerCount++;
        } else {
          invalidMarkers.push(`[${n}]`);
        }
      }
      return kept.map((n) => `[${n}]`).join('');
    });
    return out.replace(/[ \t]+([.,;:])/g, '$1');
  };

  const segments = splitProseAndCode(input.answer);
  const content = segments
    .map((s) => (s.kind === 'prose' ? processProse(s.text) : s.text))
    .join('');

  // 3. Control identifiers in prose
  const prose = splitProseAndCode(content)
    .filter((s) => s.kind === 'prose')
    .map((s) => s.text)
    .join('\n');
  const evidenceIds = new Set<string>();
  for (const { pattern } of CONTROL_ID_PATTERNS) {
    for (const m of input.evidenceText.matchAll(pattern)) evidenceIds.add(normalizeId(m[0]));
  }
  const knownBare = new Set((input.knownControlIds ?? []).map(bareControlId));
  const unverified = new Set<string>();
  for (const { pattern } of CONTROL_ID_PATTERNS) {
    for (const m of prose.matchAll(pattern)) {
      if (!evidenceIds.has(normalizeId(m[0])) && !knownBare.has(bareControlId(m[0])))
        unverified.add(m[0].trim());
    }
  }

  // 4. Statement coverage
  let citedStatements = 0;
  let uncitedStatements = 0;
  for (const block of prose.split(/\n\s*\n|\n(?=\s*(?:[-*+]|\d+\.)\s)/)) {
    const line = block.trim();
    if (!line || /^#{1,6}\s/.test(line) || /^\|?[\s:|-]+\|?$/.test(line)) continue;
    const letters = line.replace(/\[\d+\]/g, '').replace(/[^\p{L}]/gu, '');
    if (letters.length < 40) continue;
    if (/\[\d+\]/.test(line)) citedStatements++;
    else uncitedStatements++;
  }

  return {
    content,
    citedIndices,
    validMarkerCount,
    invalidMarkers,
    removedLinks,
    unverifiedControlIds: [...unverified],
    citedStatements,
    uncitedStatements,
  };
}

/** Removes citation markers from earlier assistant turns before they are sent back as history. */
export function stripCitationMarkers(text: string): string {
  return text.replace(MARKER, '');
}
