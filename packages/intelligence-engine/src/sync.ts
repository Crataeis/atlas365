import { createHash } from 'node:crypto';
import { matchDomains, type DomainDefinition } from '@atlas365/ai-core';
import {
  and,
  eq,
  inArray,
  intelligenceItemVersions,
  intelligenceItems,
  intelligenceSources,
  isNull,
  knowledgeDomains,
  notifications,
  type AtlasDatabase,
} from '@atlas365/database';
import { createGuardedFetch, type FetchLike, type OutboundPolicy } from '@atlas365/security';
import type { IntelligenceSyncResult } from '@atlas365/shared-types';
import {
  detectItemFlags,
  msrcDocumentUrls,
  parseGithubReleases,
  parseM365Roadmap,
  parseMsrcCvrf,
  parseRss,
  parseWhatsNewMarkdown,
  type FeedItem,
} from './parsers.js';

export interface FeedFetcher {
  json(url: string): Promise<unknown>;
  text(url: string): Promise<string>;
}

export interface IntelligenceContext {
  db: AtlasDatabase;
  fetcher: FeedFetcher;
  /** Reads a Microsoft Learn page as Markdown through the Microsoft Learn MCP server. */
  fetchLearnPage: (url: string) => Promise<string>;
  now?: () => Date;
}

const USER_AGENT = 'Atlas365-Intelligence/0.1';

/** HTTP fetcher for public feeds, using the SSRF-guarded fetch with size and time limits. */
export function createFeedFetcher(policy: OutboundPolicy, fetchOverride?: FetchLike): FeedFetcher {
  const fetchImpl =
    fetchOverride ??
    createGuardedFetch({ ...policy, timeoutMs: 60_000, maxResponseBytes: 40 * 1024 * 1024 });
  const get = async (url: string, accept: string) => {
    const res = await fetchImpl(url, { headers: { 'user-agent': USER_AGENT, accept } });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    return res;
  };
  return {
    json: async (url) => (await get(url, 'application/json')).json(),
    text: async (url) =>
      (await get(url, 'application/rss+xml, application/xml, text/xml, text/plain')).text(),
  };
}

type SourceRow = typeof intelligenceSources.$inferSelect;
type ItemRow = typeof intelligenceItems.$inferSelect;

async function fetchItems(ctx: IntelligenceContext, source: SourceRow): Promise<FeedItem[]> {
  switch (source.kind) {
    case 'm365-roadmap':
      return parseM365Roadmap(await ctx.fetcher.json(source.endpoint));
    case 'rss':
      return parseRss(
        await ctx.fetcher.text(source.endpoint),
        500,
        typeof source.config['pageUrl'] === 'string' ? (source.config['pageUrl'] as string) : null,
      );
    case 'github-releases':
      return parseGithubReleases(await ctx.fetcher.json(source.endpoint));
    case 'learn-page':
      return parseWhatsNewMarkdown(await ctx.fetchLearnPage(source.endpoint), source.endpoint);
    case 'msrc-cvrf': {
      const config = source.config as { documents?: number; productPattern?: string };
      const pattern = new RegExp(
        config.productPattern ?? 'Office|Microsoft 365|Exchange|SharePoint|Teams',
        'i',
      );
      const urls = msrcDocumentUrls(
        await ctx.fetcher.json(source.endpoint),
        Math.min(config.documents ?? 2, 6),
      );
      const items: FeedItem[] = [];
      for (const url of urls) items.push(...parseMsrcCvrf(await ctx.fetcher.json(url), pattern));
      // A CVE can appear in several monthly documents; keep the most recently modified entry.
      const byId = new Map<string, FeedItem>();
      for (const item of items) {
        const prev = byId.get(item.externalId);
        if (!prev || (item.modifiedAt?.getTime() ?? 0) > (prev.modifiedAt?.getTime() ?? 0))
          byId.set(item.externalId, item);
      }
      return [...byId.values()];
    }
    default:
      throw new Error(`Unsupported source kind ${source.kind}`);
  }
}

/** Fields whose change creates a new item version. */
const SNAPSHOT_FIELDS = [
  'title',
  'summary',
  'url',
  'products',
  'status',
  'releasePhases',
  'severity',
  'publishedAt',
  'modifiedAt',
  'plannedDate',
] as const;
type Snapshot = Record<(typeof SNAPSHOT_FIELDS)[number], unknown>;

function snapshotOf(item: FeedItem): Snapshot {
  return {
    title: item.title,
    summary: item.summary,
    url: item.url,
    products: [...item.products].sort(),
    status: item.status,
    releasePhases: [...item.releasePhases].sort(),
    severity: item.severity,
    publishedAt: item.publishedAt?.toISOString() ?? null,
    modifiedAt: item.modifiedAt?.toISOString() ?? null,
    plannedDate: item.plannedDate,
  };
}

function snapshotOfRow(row: ItemRow): Snapshot {
  return {
    title: row.title,
    summary: row.summary,
    url: row.url,
    products: [...row.products].sort(),
    status: row.status,
    releasePhases: [...row.releasePhases].sort(),
    severity: row.severity,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    modifiedAt: row.modifiedAt?.toISOString() ?? null,
    plannedDate: row.plannedDate,
  };
}

function hashOf(snapshot: Snapshot): string {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

/** Field-level differences between two snapshots (for version history). */
export function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
): { field: string; from: unknown; to: unknown }[] {
  return SNAPSHOT_FIELDS.filter((f) => JSON.stringify(before[f]) !== JSON.stringify(after[f])).map(
    (field) => ({
      field,
      from: before[field],
      to: after[field],
    }),
  );
}

/** Sources whose feeds are complete snapshots: an item missing from the feed was removed. */
const FULL_SNAPSHOT_KINDS = new Set(['m365-roadmap', 'learn-page']);

/**
 * Synchronises one intelligence source: fetch → normalise → change detection against stored items →
 * new versions with field-level changes → notifications. The first successful sync is the baseline
 * and does not create notifications.
 */
export async function syncIntelligenceSource(
  ctx: IntelligenceContext,
  sourceId: string,
): Promise<IntelligenceSyncResult> {
  const now = ctx.now?.() ?? new Date();
  const [source] = await ctx.db
    .select()
    .from(intelligenceSources)
    .where(eq(intelligenceSources.id, sourceId))
    .limit(1);
  if (!source) throw new Error('Intelligence source not found');
  await ctx.db
    .update(intelligenceSources)
    .set({ lastSyncStatus: 'running' })
    .where(eq(intelligenceSources.id, sourceId));

  let feed: FeedItem[];
  try {
    feed = await fetchItems(ctx, source);
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
    await ctx.db
      .update(intelligenceSources)
      .set({ lastSyncStatus: 'failed', lastError: message, lastSyncedAt: now })
      .where(eq(intelligenceSources.id, sourceId));
    if (source.lastSyncStatus !== 'failed') {
      await ctx.db.insert(notifications).values({
        kind: 'source-failure',
        title: `Synchronisation failed: ${source.name}`,
        body: message,
      });
    }
    throw error;
  }

  const domainRows = await ctx.db
    .select()
    .from(knowledgeDomains)
    .where(eq(knowledgeDomains.enabled, true));
  const domains: DomainDefinition[] = domainRows.map((d) => ({
    key: d.key,
    name: d.name,
    keywords: d.keywords,
  }));
  const existing = await ctx.db
    .select()
    .from(intelligenceItems)
    .where(eq(intelligenceItems.sourceId, sourceId));
  const byExternal = new Map(existing.map((r) => [r.externalId, r]));
  const baseline = source.baselineCompletedAt !== null;
  const result: IntelligenceSyncResult = {
    fetched: feed.length,
    created: 0,
    changed: 0,
    unchanged: 0,
    removed: 0,
    notifications: 0,
  };
  const seen = new Set<string>();
  const unchangedIds: string[] = [];
  const pendingNotifications: (typeof notifications.$inferInsert & { externalId: string })[] = [];

  const unique = [...new Map(feed.map((f) => [f.externalId, f])).values()];
  for (let i = 0; i < unique.length; i += 200) {
    const batch = unique.slice(i, i + 200);
    await ctx.db.transaction(async (tx) => {
      for (const item of batch) {
        seen.add(item.externalId);
        const snapshot = snapshotOf(item);
        const hash = hashOf(snapshot);
        const flags = detectItemFlags(item);
        const itemDomains = matchDomains(
          `${item.title}\n${item.products.join(' ')}\n${item.summary.slice(0, 400)}`,
          domains,
        );
        const values = {
          category: source.category,
          title: item.title,
          summary: item.summary,
          url: item.url,
          products: item.products,
          domains: itemDomains,
          status: item.status,
          releasePhases: item.releasePhases,
          severity: item.severity,
          flags,
          publishedAt: item.publishedAt,
          modifiedAt: item.modifiedAt,
          plannedDate: item.plannedDate,
          contentHash: hash,
        };
        const prev = byExternal.get(item.externalId);
        if (!prev) {
          const [created] = await tx
            .insert(intelligenceItems)
            .values({
              sourceId,
              externalId: item.externalId,
              ...values,
              firstSeenAt: now,
              lastSeenAt: now,
              lastChangedAt: now,
            })
            .returning({ id: intelligenceItems.id });
          await tx.insert(intelligenceItemVersions).values({
            itemId: created!.id,
            version: 1,
            contentHash: hash,
            snapshot,
            retrievedAt: now,
          });
          result.created++;
          if (baseline) {
            if (source.category === 'security-advisory' && item.severity === 'Critical') {
              pendingNotifications.push({
                externalId: item.externalId,
                kind: 'new-advisory',
                title: `Critical: ${item.title}`,
                body: item.products.slice(0, 5).join(', '),
                itemId: created!.id,
              });
            } else if (source.category === 'framework-update') {
              pendingNotifications.push({
                externalId: item.externalId,
                kind: 'framework-update',
                title: `${source.name}: ${item.title}`,
                body: item.summary.slice(0, 300),
                itemId: created!.id,
              });
            } else if (flags.includes('deprecation')) {
              pendingNotifications.push({
                externalId: item.externalId,
                kind: 'deprecation',
                title: `Retirement or deprecation: ${item.title}`,
                body: item.plannedDate ?? '',
                itemId: created!.id,
              });
            }
          }
          continue;
        }
        if (prev.contentHash === hash && prev.removedAt === null) {
          unchangedIds.push(prev.id);
          result.unchanged++;
          continue;
        }
        const changes = diffSnapshots(snapshotOfRow(prev), snapshot);
        if (changes.length === 0) {
          // Re-appeared after removal without content changes.
          await tx
            .update(intelligenceItems)
            .set({ removedAt: null, lastSeenAt: now })
            .where(eq(intelligenceItems.id, prev.id));
          result.unchanged++;
          continue;
        }
        const version = prev.version + 1;
        await tx
          .update(intelligenceItems)
          .set({ ...values, version, lastSeenAt: now, lastChangedAt: now, removedAt: null })
          .where(eq(intelligenceItems.id, prev.id));
        await tx.insert(intelligenceItemVersions).values({
          itemId: prev.id,
          version,
          contentHash: hash,
          snapshot,
          changes,
          retrievedAt: now,
        });
        result.changed++;
        if (baseline) {
          const newlyDeprecated =
            flags.includes('deprecation') && !prev.flags.includes('deprecation');
          const statusChange = changes.find((c) => c.field === 'status');
          if (newlyDeprecated) {
            pendingNotifications.push({
              externalId: item.externalId,
              kind: 'deprecation',
              title: `Retirement or deprecation: ${item.title}`,
              body: item.plannedDate ?? '',
              itemId: prev.id,
            });
          } else if (statusChange && itemDomains.length > 0) {
            pendingNotifications.push({
              externalId: item.externalId,
              kind: 'item-changed',
              title: `${item.title}: ${String(statusChange.from ?? '—')} → ${String(statusChange.to ?? '—')}`,
              body: item.products.slice(0, 5).join(', '),
              itemId: prev.id,
            });
          }
        }
      }
    });
  }

  for (let i = 0; i < unchangedIds.length; i += 500) {
    await ctx.db
      .update(intelligenceItems)
      .set({ lastSeenAt: now })
      .where(inArray(intelligenceItems.id, unchangedIds.slice(i, i + 500)));
  }
  if (FULL_SNAPSHOT_KINDS.has(source.kind) && feed.length > 0) {
    const missing = existing
      .filter((r) => !seen.has(r.externalId) && r.removedAt === null)
      .map((r) => r.id);
    for (let i = 0; i < missing.length; i += 500) {
      await ctx.db
        .update(intelligenceItems)
        .set({ removedAt: now })
        .where(
          and(
            inArray(intelligenceItems.id, missing.slice(i, i + 500)),
            isNull(intelligenceItems.removedAt),
          ),
        );
    }
    result.removed = missing.length;
  }
  if (pendingNotifications.length > 0) {
    await ctx.db
      .insert(notifications)
      .values(pendingNotifications.map(({ externalId: _e, ...n }) => n));
    result.notifications = pendingNotifications.length;
  }
  await ctx.db
    .update(intelligenceSources)
    .set({
      lastSyncStatus: 'succeeded',
      lastError: null,
      lastSyncedAt: now,
      ...(baseline ? {} : { baselineCompletedAt: now }),
    })
    .where(eq(intelligenceSources.id, sourceId));
  return result;
}

/** Enabled sources whose sync interval has elapsed. */
export async function dueIntelligenceSources(
  db: AtlasDatabase,
  now = new Date(),
): Promise<SourceRow[]> {
  const sources = await db
    .select()
    .from(intelligenceSources)
    .where(eq(intelligenceSources.enabled, true));
  return sources.filter(
    (s) =>
      !s.lastSyncedAt || now.getTime() - s.lastSyncedAt.getTime() >= s.syncIntervalHours * 3600_000,
  );
}
