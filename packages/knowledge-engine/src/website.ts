import { createGuardedFetch, type OutboundPolicy, type FetchLike } from '@atlas365/security';
import { htmlToMarkdown } from './extraction.js';

export const ATLAS_USER_AGENT = 'Atlas365-KnowledgeSync/0.1 (+approved-source-sync)';

export class WebsiteFetchError extends Error {
  constructor(
    message: string,
    public readonly reason: 'robots-disallowed' | 'http-error' | 'unsupported-content' | 'network',
  ) {
    super(message);
    this.name = 'WebsiteFetchError';
  }
}

export interface FetchedPage {
  url: string;
  title: string | null;
  /** Markdown converted from the HTML (stored as the document original for indexing). */
  markdown: string;
  lastModified: Date | null;
}

/**
 * Fetches one administrator-approved web page. robots.txt is respected (a disallowed page is not
 * downloaded), only HTML/text content is accepted, and all requests use the SSRF-guarded fetch.
 */
export async function fetchApprovedPage(
  url: string,
  policy: OutboundPolicy,
  options: { fetch?: FetchLike; timeoutMs?: number; maxBytes?: number } = {},
): Promise<FetchedPage> {
  const fetchImpl =
    options.fetch ??
    createGuardedFetch({
      ...policy,
      timeoutMs: options.timeoutMs ?? 20_000,
      maxResponseBytes: options.maxBytes ?? 5 * 1024 * 1024,
    });
  const target = new URL(url);

  // robots.txt: a missing file (404) allows crawling; other failures are treated as disallowed.
  const robotsUrl = new URL('/robots.txt', target).toString();
  let robotsTxt = '';
  try {
    const res = await fetchImpl(robotsUrl, { headers: { 'user-agent': ATLAS_USER_AGENT } });
    if (res.ok) robotsTxt = await res.text();
    else if (res.status >= 500)
      throw new WebsiteFetchError(
        `robots.txt unavailable (HTTP ${res.status})`,
        'robots-disallowed',
      );
  } catch (error) {
    if (error instanceof WebsiteFetchError) throw error;
    throw new WebsiteFetchError(
      `Could not retrieve robots.txt: ${error instanceof Error ? error.message : String(error)}`,
      'network',
    );
  }
  if (robotsTxt) {
    const robotsParser = (await import('robots-parser')).default;
    const robots = robotsParser(robotsUrl, robotsTxt);
    if (robots.isDisallowed(target.toString(), ATLAS_USER_AGENT)) {
      throw new WebsiteFetchError(
        'Fetching this page is not permitted by the site’s robots.txt',
        'robots-disallowed',
      );
    }
  }

  let res: Response;
  try {
    res = await fetchImpl(target.toString(), {
      headers: { 'user-agent': ATLAS_USER_AGENT, accept: 'text/html,text/plain;q=0.8' },
    });
  } catch (error) {
    throw new WebsiteFetchError(
      `Request failed: ${error instanceof Error ? error.message : String(error)}`,
      'network',
    );
  }
  if (!res.ok) throw new WebsiteFetchError(`HTTP ${res.status}`, 'http-error');
  const type = res.headers.get('content-type') ?? '';
  const body = await res.text();
  const lastModifiedHeader = res.headers.get('last-modified');
  const lastModified =
    lastModifiedHeader && !Number.isNaN(Date.parse(lastModifiedHeader))
      ? new Date(lastModifiedHeader)
      : null;
  if (type.includes('text/html')) {
    const title = /<title[^>]*>([^<]{1,300})<\/title>/i.exec(body)?.[1]?.trim() ?? null;
    return { url: target.toString(), title, markdown: await htmlToMarkdown(body), lastModified };
  }
  if (type.includes('text/plain') || type.includes('text/markdown')) {
    return { url: target.toString(), title: null, markdown: body, lastModified };
  }
  throw new WebsiteFetchError(
    `Unsupported content type "${type || 'unknown'}"`,
    'unsupported-content',
  );
}
