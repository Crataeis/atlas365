import {
  detectEvidenceFlags,
  lexicalScore,
  publisherForUrl,
  significantTerms,
  splitMarkdownSections,
  type Evidence,
} from '@atlas365/source-connectors';
import { normalizeUrl } from './citation-validation.js';

function evidenceKey(e: Evidence): string {
  return `${normalizeUrl(e.url) ?? e.url}#${(e.section ?? '').toLowerCase()}#${e.evidenceKind}`;
}

/** Removes duplicates (same page + section) keeping the best-ranked occurrence. */
export function dedupeEvidence(items: readonly Evidence[]): Evidence[] {
  const seen = new Map<string, Evidence>();
  for (const e of items) {
    const key = evidenceKey(e);
    const prev = seen.get(key);
    if (!prev || e.rank < prev.rank) seen.set(key, e);
  }
  return [...seen.values()];
}

/** Picks the distinct article URLs worth fetching in full (best-ranked first). */
export function pickArticlesToFetch(
  searchEvidence: readonly Evidence[],
  count: number,
): Evidence[] {
  if (count <= 0) return [];
  const byPage = new Map<string, Evidence>();
  const sorted = [...searchEvidence]
    .filter((e) => e.evidenceKind === 'documentation')
    .sort((a, b) => a.rank - b.rank);
  for (const e of sorted) {
    const page = (() => {
      try {
        const u = new URL(e.url);
        u.hash = '';
        return u.toString();
      } catch {
        return e.url;
      }
    })();
    if (!byPage.has(page)) byPage.set(page, { ...e, url: page });
    if (byPage.size >= count) break;
  }
  return [...byPage.values()];
}

/**
 * Turns a fetched article into section-level evidence, keeping the sections most relevant to the
 * question. Sections stay intact (headings are never separated from their content).
 */
export function sectionsFromArticle(params: {
  markdown: string;
  url: string;
  fallbackTitle: string;
  queryText: string;
  retrievedAt: Date;
  toolName: string;
  serverName: string;
  toolExecutionId: string | null;
  maxSections: number;
  maxSectionChars: number;
}): Evidence[] {
  const { title, sections } = splitMarkdownSections(params.markdown);
  const terms = significantTerms(params.queryText);
  const docTitle = title ?? params.fallbackTitle;
  return sections
    .map((s, position) => ({ s, position, score: lexicalScore(terms, s.content, s.path) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.position - b.position)
    .slice(0, params.maxSections)
    .map(({ s }, i) => ({
      sourceKind: 'microsoft-learn' as const,
      evidenceKind: 'documentation' as const,
      title: docTitle,
      publisher: publisherForUrl(params.url),
      url: params.url,
      section: s.path,
      pageNumber: null,
      controlId: null,
      frameworkVersion: null,
      publishedAt: null,
      modifiedAt: null,
      retrievedAt: params.retrievedAt,
      content:
        s.content.length > params.maxSectionChars
          ? `${s.content.slice(0, params.maxSectionChars)}\n[…]`
          : s.content,
      toolName: params.toolName,
      serverName: params.serverName,
      toolExecutionId: params.toolExecutionId,
      flags: detectEvidenceFlags(docTitle, s.content),
      rank: i,
      query: null,
    }));
}

/**
 * Orders and caps the evidence presented to the model. Overlap with the user's own question
 * weighs twice as much as overlap with the generated search queries (which can drift), followed
 * by search rank. At most `perPage` sections of the same page are kept so one article cannot
 * crowd out other sources.
 */
export function rankEvidence(
  items: readonly Evidence[],
  question: string,
  queries: readonly string[],
  max: number,
  perPage = 4,
): Evidence[] {
  const questionTerms = significantTerms(question);
  const queryTerms = significantTerms(queries.join(' '));
  const scored = dedupeEvidence(items)
    .map((e) => {
      const text = `${e.title}\n${e.content}`;
      return {
        e,
        score:
          2 * lexicalScore(questionTerms, text, e.section) +
          lexicalScore(queryTerms, text, e.section) +
          (e.query === null ? 0.25 : 0) - // fetched sections were already selected for relevance
          e.rank * 0.03,
      };
    })
    .sort((a, b) => b.score - a.score);
  const perPageCount = new Map<string, number>();
  const selected: Evidence[] = [];
  for (const { e } of scored) {
    const page = e.url.split('#')[0]!;
    const n = perPageCount.get(page) ?? 0;
    if (n >= perPage) continue;
    perPageCount.set(page, n + 1);
    selected.push(e);
    if (selected.length >= max) break;
  }
  return selected;
}

/** True when at least one evidence item shares meaningful terms with the question. */
export function hasRelevantEvidence(items: readonly Evidence[], question: string): boolean {
  const terms = significantTerms(question);
  if (terms.length === 0) return items.length > 0;
  return items.some((e) => lexicalScore(terms, `${e.title}\n${e.content}`, e.section) >= 0.2);
}
