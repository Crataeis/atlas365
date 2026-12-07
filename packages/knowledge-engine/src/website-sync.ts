import { eq, knowledgeSources, syncHistory } from '@atlas365/database';
import type { FetchLike, OutboundPolicy } from '@atlas365/security';
import type { DataClassification } from '@atlas365/shared-types';
import { registerDocumentVersion, type IngestionContext } from './ingestion.js';
import { WebsiteFetchError, fetchApprovedPage } from './website.js';

export interface SyncResult {
  pages: number;
  changed: number;
  unchanged: number;
  failed: number;
  /** Document versions that must be ingested (queue them). */
  toIngest: { versionId: string; runId: string }[];
}

/**
 * Synchronises a website knowledge source: fetches every approved URL (robots.txt respected),
 * registers changed pages as new document versions (unchanged content is detected by hash) and
 * records failures in the sync history. Only URLs explicitly approved on the source are fetched.
 */
export async function syncWebsiteSource(
  ctx: IngestionContext,
  sourceId: string,
  policy: OutboundPolicy,
  options: { fetch?: FetchLike; createdBy?: string | null } = {},
): Promise<SyncResult> {
  const [source] = await ctx.db
    .select()
    .from(knowledgeSources)
    .where(eq(knowledgeSources.id, sourceId))
    .limit(1);
  if (!source || source.type !== 'website') throw new Error('Website source not found');
  if (!source.enabled) throw new Error('The source is disabled');
  await ctx.db
    .update(knowledgeSources)
    .set({ lastSyncStatus: 'running' })
    .where(eq(knowledgeSources.id, sourceId));

  const result: SyncResult = {
    pages: source.websiteUrls.length,
    changed: 0,
    unchanged: 0,
    failed: 0,
    toIngest: [],
  };
  for (const url of source.websiteUrls) {
    try {
      const page = await fetchApprovedPage(
        url,
        policy,
        options.fetch ? { fetch: options.fetch } : {},
      );
      const reg = await registerDocumentVersion(ctx, {
        sourceId,
        title: page.title ?? url,
        originalUri: url,
        fileName: 'page.md',
        data: new TextEncoder().encode(page.markdown),
        mediaType: 'text/markdown',
        classification: source.classification as DataClassification,
        modifiedAt: page.lastModified ?? undefined,
        createdBy: options.createdBy ?? null,
        trigger: 'sync',
      });
      if (reg.status === 'created') {
        result.changed++;
        result.toIngest.push({ versionId: reg.versionId, runId: reg.runId });
      } else {
        result.unchanged++;
      }
    } catch (error) {
      result.failed++;
      await ctx.db.insert(syncHistory).values({
        sourceId,
        trigger: 'sync',
        status:
          error instanceof WebsiteFetchError && error.reason === 'robots-disallowed'
            ? 'skipped'
            : 'failed',
        detail: url,
        error: (error instanceof Error ? error.message : String(error)).slice(0, 1000),
        finishedAt: new Date(),
      });
    }
  }
  await ctx.db
    .update(knowledgeSources)
    .set({
      lastSyncedAt: new Date(),
      lastSyncStatus: result.failed > 0 && result.failed === result.pages ? 'failed' : 'succeeded',
    })
    .where(eq(knowledgeSources.id, sourceId));
  return result;
}
