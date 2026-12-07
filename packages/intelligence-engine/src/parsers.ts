import { XMLParser } from 'fast-xml-parser';

/** Feed item normalised across source types. All values come from the source. */
export interface FeedItem {
  externalId: string;
  title: string;
  summary: string;
  url: string | null;
  products: string[];
  status: string | null;
  releasePhases: string[];
  severity: string | null;
  publishedAt: Date | null;
  modifiedAt: Date | null;
  plannedDate: string | null;
}

export class FeedParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FeedParseError';
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Converts HTML fragments from feeds to plain text. */
export function htmlToText(html: string | null | undefined, max = 4000): string {
  if (!html) return '';
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|li|div|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e.startsWith('#x')) return String.fromCodePoint(parseInt(e.slice(2), 16));
      if (e.startsWith('#')) return String.fromCodePoint(parseInt(e.slice(1), 10));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function date(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) return null;
  // Roadmap timestamps have no zone; the API publishes UTC.
  const d = new Date(/T\d\d:\d\d(:\d\d)?$/.test(value) ? `${value}Z` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Microsoft 365 Roadmap public API (array of features). */
export function parseM365Roadmap(json: unknown): FeedItem[] {
  if (!Array.isArray(json))
    throw new FeedParseError('Unexpected Microsoft 365 Roadmap response (expected an array)');
  return json
    .filter(
      (x): x is Record<string, unknown> =>
        !!x && typeof x === 'object' && x['id'] !== undefined && typeof x['title'] === 'string',
    )
    .map((x) => {
      const tags = (x['tagsContainer'] ?? {}) as Record<string, { tagName?: string }[] | undefined>;
      const names = (k: string) =>
        (tags[k] ?? []).map((t) => t.tagName).filter((t): t is string => !!t);
      const id = String(x['id']);
      const more =
        typeof x['moreInfoLink'] === 'string' && /^https:\/\//.test(x['moreInfoLink'])
          ? x['moreInfoLink']
          : null;
      return {
        externalId: id,
        title: (x['title'] as string).trim(),
        summary: htmlToText(x['description'] as string | undefined),
        // Link format used by Microsoft's own documentation for roadmap items.
        url:
          more ??
          `https://www.microsoft.com/microsoft-365/roadmap?filters=&searchterms=${encodeURIComponent(id)}`,
        products: names('products'),
        status: typeof x['status'] === 'string' ? x['status'] : null,
        releasePhases: names('releasePhase'),
        severity: null,
        publishedAt: date(x['created']),
        modifiedAt: date(x['modified']),
        plannedDate:
          [
            x['publicPreviewDate'] && `Preview: ${x['publicPreviewDate']}`,
            x['publicDisclosureAvailabilityDate'] && `GA: ${x['publicDisclosureAvailabilityDate']}`,
          ]
            .filter(Boolean)
            .join(' · ') || null,
      };
    });
}

/** RSS 2.0 feeds (e.g. the Microsoft Graph changelog). */
export function parseRss(xml: string, limit = 500, fallbackUrl: string | null = null): FeedItem[] {
  let doc: Record<string, unknown>;
  try {
    doc = new XMLParser({
      ignoreAttributes: false,
      processEntities: true,
      htmlEntities: true,
    }).parse(xml) as Record<string, unknown>;
  } catch (error) {
    throw new FeedParseError(
      `Invalid RSS: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const channel = (doc['rss'] as { channel?: Record<string, unknown> } | undefined)?.channel;
  if (!channel) throw new FeedParseError('Not an RSS 2.0 feed');
  const raw = channel['item'];
  const items = (Array.isArray(raw) ? raw : raw ? [raw] : []) as Record<string, unknown>[];
  const text = (v: unknown): string =>
    typeof v === 'string'
      ? v
      : v && typeof v === 'object' && '#text' in v
        ? String((v as Record<string, unknown>)['#text'])
        : '';
  return items.slice(0, limit).map((item) => {
    const link = text(item['link']).trim();
    const guid = text(item['guid']).trim();
    const categories = item['category']
      ? (Array.isArray(item['category']) ? item['category'] : [item['category']])
          .map(text)
          .filter(Boolean)
      : [];
    // Items without their own link point to the first documentation link in their description,
    // otherwise to the feed's public page.
    const descriptionLink = /href="(https:\/\/[^"]+)"/.exec(text(item['description']))?.[1] ?? null;
    return {
      externalId: guid || link || text(item['title']),
      title: htmlToText(text(item['title']), 300),
      summary: htmlToText(text(item['description'])),
      url: /^https?:\/\//.test(link) ? link : (descriptionLink ?? fallbackUrl),
      products: categories,
      status: null,
      releasePhases: [],
      severity: null,
      publishedAt: date(text(item['pubDate'])),
      modifiedAt: null,
      plannedDate: null,
    };
  });
}

/** GitHub releases API (e.g. NIST OSCAL content). */
export function parseGithubReleases(json: unknown): FeedItem[] {
  if (!Array.isArray(json)) throw new FeedParseError('Unexpected GitHub releases response');
  return (json as Record<string, unknown>[])
    .filter((r) => r['draft'] !== true)
    .map((r) => ({
      externalId: String(r['id'] ?? r['tag_name']),
      title: String(r['name'] || r['tag_name'] || 'Release'),
      summary: htmlToText(String(r['body'] ?? '')),
      url: typeof r['html_url'] === 'string' ? r['html_url'] : null,
      products: [],
      status: r['prerelease'] === true ? 'Pre-release' : 'Released',
      releasePhases: [],
      severity: null,
      publishedAt: date(r['published_at']),
      modifiedAt: null,
      plannedDate: null,
    }));
}

/**
 * Microsoft Learn "What's new" pages (Markdown from the Learn MCP fetch tool): each level-3 heading
 * under a level-2 period heading (e.g. "## November 2026") becomes an item.
 */
export function parseWhatsNewMarkdown(markdown: string, pageUrl: string): FeedItem[] {
  const items: FeedItem[] = [];
  let period: string | null = null;
  let current: { title: string; lines: string[] } | null = null;
  let inFence = false;
  const flush = () => {
    if (current && period) {
      const summary = current.lines.join('\n').trim();
      const service = /\*\*Service category:\*\*\s*([^*\n]+)/i.exec(summary)?.[1]?.trim();
      const type = /\*\*Type:\*\*\s*([^*\n]+)/i.exec(summary)?.[1]?.trim() ?? null;
      items.push({
        externalId: `${period} › ${current.title}`.slice(0, 400),
        title: current.title,
        summary: summary.replace(/[*_`]/g, '').slice(0, 4000),
        url: pageUrl,
        products: service ? [service] : [],
        status: type,
        releasePhases: /public preview|\(preview\)/i.test(`${current.title} ${type ?? ''}`)
          ? ['Preview']
          : /general availability|\bGA\b/.test(`${current.title} ${type ?? ''}`)
            ? ['General Availability']
            : [],
        severity: null,
        publishedAt: periodDate(period),
        modifiedAt: null,
        plannedDate: datedPeriod(period),
      });
    }
    current = null;
  };
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const h = !inFence ? /^(#{2,4})\s+(.+?)\s*$/.exec(line) : null;
    if (h) {
      const level = h[1]!.length;
      if (level === 2) {
        flush();
        period = h[2]!.trim();
        continue;
      }
      if (level === 3) {
        flush();
        current = { title: h[2]!.replace(/\*\*/g, '').trim(), lines: [] };
        continue;
      }
    }
    if (current) {
      current.lines.push(line);
    } else if (period) {
      // Pages that list changes as bullets: "- (Preview) **Title**: description".
      const bullet =
        /^[-*]\s+(\((?:preview|ga|general availability)\)\s*)?\*\*(.+?)\*\*:?\s*(.*)$/i.exec(line);
      if (bullet) {
        const phase = bullet[1]
          ? /preview/i.test(bullet[1])
            ? ['Preview']
            : ['General Availability']
          : [];
        items.push({
          externalId: `${period} › ${bullet[2]!.trim()}`.slice(0, 400),
          title: bullet[2]!.trim(),
          summary: bullet[3]!
            .replace(/[*_`]/g, '')
            .replace(/\]\([^)]+\)/g, ']')
            .slice(0, 4000),
          url: pageUrl,
          products: [],
          status: null,
          releasePhases: phase,
          severity: null,
          publishedAt: periodDate(period),
          modifiedAt: null,
          plannedDate: datedPeriod(period),
        });
      }
    }
  }
  flush();
  return items;
}

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

/** The period heading as planned date, only when it is a date ("Week of …, 2026", "November 2026"), not a section such as "Notices". */
function datedPeriod(period: string): string | null {
  return /\b(19|20)\d{2}\b/.test(period) ? period : null;
}

function periodDate(period: string): Date | null {
  const m =
    /(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{4})/i.exec(
      period,
    );
  if (m) return new Date(Date.UTC(Number(m[2]), MONTHS.indexOf(m[1]!.toLowerCase()), 1));
  const w = /week of\s+([a-z]+)\s+(\d{1,2}),?\s+(\d{4})/i.exec(period);
  if (w && MONTHS.includes(w[1]!.toLowerCase()))
    return new Date(Date.UTC(Number(w[3]), MONTHS.indexOf(w[1]!.toLowerCase()), Number(w[2])));
  return null;
}

/** MSRC CVRF "updates" list → newest release document URLs. */
export function msrcDocumentUrls(json: unknown, count: number): string[] {
  const value = (json as { value?: { CvrfUrl?: string; InitialReleaseDate?: string }[] } | null)
    ?.value;
  if (!Array.isArray(value)) throw new FeedParseError('Unexpected MSRC updates response');
  return value
    .filter(
      (v) =>
        typeof v.CvrfUrl === 'string' && v.CvrfUrl.startsWith('https://api.msrc.microsoft.com/'),
    )
    .sort((a, b) => Date.parse(b.InitialReleaseDate ?? '') - Date.parse(a.InitialReleaseDate ?? ''))
    .slice(0, count)
    .map((v) => v.CvrfUrl!);
}

interface CvrfVulnerability {
  CVE?: string;
  Title?: { Value?: string };
  Notes?: { Title?: string; Type?: number; Value?: string }[];
  Threats?: { Type?: number; Description?: { Value?: string }; ProductID?: string[] }[];
  ProductStatuses?: { ProductID?: string[] }[];
  RevisionHistory?: { Date?: string; Description?: { Value?: string } }[];
}

/** Parses an MSRC CVRF document, keeping CVEs that affect products matching `productPattern`. */
export function parseMsrcCvrf(json: unknown, productPattern: RegExp): FeedItem[] {
  const doc = json as {
    ProductTree?: { FullProductName?: { ProductID: string; Value: string }[] };
    Vulnerability?: CvrfVulnerability[];
  };
  if (!doc || !Array.isArray(doc.Vulnerability))
    throw new FeedParseError('Unexpected CVRF document');
  const names = new Map(
    (doc.ProductTree?.FullProductName ?? []).map((p) => [p.ProductID, p.Value]),
  );
  const items: FeedItem[] = [];
  for (const v of doc.Vulnerability) {
    if (!v.CVE) continue;
    const productIds = new Set((v.ProductStatuses ?? []).flatMap((s) => s.ProductID ?? []));
    const products = [
      ...new Set(
        [...productIds]
          .map((id) => names.get(id))
          .filter((n): n is string => !!n && productPattern.test(n)),
      ),
    ];
    if (products.length === 0) continue;
    const severities = (v.Threats ?? [])
      .filter((t) => t.Type === 3)
      .map((t) => t.Description?.Value)
      .filter(Boolean) as string[];
    const order = ['Critical', 'Important', 'Moderate', 'Low'];
    const severity = order.find((s) => severities.includes(s)) ?? severities[0] ?? null;
    const revisions = (v.RevisionHistory ?? [])
      .map((r) => date(r.Date))
      .filter((d): d is Date => !!d)
      .sort((a, b) => a.getTime() - b.getTime());
    const description = (v.Notes ?? []).find(
      (n) => n.Title === 'Description' || n.Type === 2,
    )?.Value;
    items.push({
      externalId: v.CVE,
      title: `${v.CVE}: ${v.Title?.Value ?? 'Security update'}`,
      summary: htmlToText(description) || `Affects: ${products.slice(0, 10).join(', ')}`,
      url: `https://msrc.microsoft.com/update-guide/vulnerability/${encodeURIComponent(v.CVE)}`,
      products: products.slice(0, 30),
      status: null,
      releasePhases: [],
      severity,
      publishedAt: revisions[0] ?? null,
      modifiedAt: revisions.at(-1) ?? null,
      plannedDate: null,
    });
  }
  return items;
}

const DEPRECATION =
  /\b(retir(e|ed|es|ing|ement)|deprecat(e|ed|es|ion|ing)|end of (support|life)|no longer (be )?(supported|available)|will be removed|sunset)\b/i;
const LICENSING = /\b(licen[cs](e|es|ing)|Entra ID P[12]|E[35]\b|Business Premium|add-on)\b/i;

/** Detects lifecycle signals for an item (application logic). */
export function detectItemFlags(
  item: FeedItem,
): ('preview' | 'general-availability' | 'deprecation' | 'licensing' | 'critical')[] {
  const text = `${item.title}\n${item.summary}`;
  const flags = new Set<
    'preview' | 'general-availability' | 'deprecation' | 'licensing' | 'critical'
  >();
  if (
    item.releasePhases.some((p) => /preview/i.test(p)) ||
    /\(preview\)|public preview/i.test(item.title)
  )
    flags.add('preview');
  if (item.releasePhases.some((p) => /general availability/i.test(p)))
    flags.add('general-availability');
  if (DEPRECATION.test(text)) flags.add('deprecation');
  if (LICENSING.test(text)) flags.add('licensing');
  if (item.severity === 'Critical') flags.add('critical');
  return [...flags];
}
