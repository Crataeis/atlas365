import type { Logger } from 'pino';
import {
  APPLICATION_SETTINGS_KEY,
  DEFAULT_APPLICATION_SETTINGS,
  applicationSettings,
  auditLogs,
  conversations,
  eq,
  lt,
  mcpServers,
  mcpTools,
  and,
  inArray,
  isNotNull,
  knowledgeSources,
  researchRuns,
  type AtlasDatabase,
} from '@atlas365/database';
import { syncWebsiteSource, type IngestionContext } from '@atlas365/knowledge-engine';
import { discoverServer, type McpServerConnectionConfig } from '@atlas365/mcp-client';
import type { FetchLike, OutboundPolicy, SecretBox } from '@atlas365/security';

export interface JobContext {
  db: AtlasDatabase;
  logger: Logger;
  policy: OutboundPolicy;
  secretBox: SecretBox | null;
  /** Test double for outbound HTTP. */
  fetchOverride?: FetchLike;
  now?: () => Date;
}

/**
 * Checks every enabled MCP server: connects, lists tools and records connection status and
 * last successful connection. The tool allowlist is never changed by this job.
 */
export async function runMcpHealthCheck(
  ctx: JobContext,
): Promise<{ checked: number; failed: number }> {
  const servers = await ctx.db.select().from(mcpServers).where(eq(mcpServers.enabled, true));
  let failed = 0;
  for (const server of servers) {
    const now = ctx.now?.() ?? new Date();
    try {
      if (server.secretEncrypted && !ctx.secretBox)
        throw new Error('Secrets key unavailable to the worker');
      const config: McpServerConnectionConfig = {
        id: server.id,
        name: server.name,
        endpoint: server.endpoint,
        transport: server.transport as McpServerConnectionConfig['transport'],
        authType: server.authType as McpServerConnectionConfig['authType'],
        authHeaderName: server.authHeaderName,
        secret: server.secretEncrypted
          ? ctx.secretBox!.decrypt(server.secretEncrypted, `mcp_servers:${server.id}:secret`)
          : null,
        timeoutMs: server.timeoutMs,
        maxResponseBytes: server.maxResponseBytes,
      };
      const result = await discoverServer(
        config,
        ctx.policy,
        AbortSignal.timeout(server.timeoutMs * 2),
        ctx.fetchOverride,
      );
      await ctx.db
        .update(mcpServers)
        .set({
          status: 'connected',
          serverName: result.serverName,
          serverVersion: result.serverVersion,
          lastConnectedAt: now,
          lastCheckedAt: now,
          lastError: null,
        })
        .where(eq(mcpServers.id, server.id));
      const names = result.tools.map((t) => t.name);
      if (names.length > 0) {
        await ctx.db
          .update(mcpTools)
          .set({ lastSeenAt: now })
          .where(and(eq(mcpTools.serverId, server.id), inArray(mcpTools.name, names)));
      }
    } catch (error) {
      failed++;
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      await ctx.db
        .update(mcpServers)
        .set({ status: 'error', lastCheckedAt: now, lastError: message })
        .where(eq(mcpServers.id, server.id));
      ctx.logger.warn({ serverId: server.id, error: message }, 'MCP health check failed');
    }
  }
  return { checked: servers.length, failed };
}

export interface RetentionResult {
  conversationsDeleted: number;
  researchRunsDeleted: number;
  auditLogsDeleted: number;
}

/** Applies the configured data retention policies. */
export async function runRetentionCleanup(ctx: JobContext): Promise<RetentionResult> {
  const now = ctx.now?.() ?? new Date();
  const [row] = await ctx.db
    .select()
    .from(applicationSettings)
    .where(eq(applicationSettings.key, APPLICATION_SETTINGS_KEY))
    .limit(1);
  const settings = {
    ...DEFAULT_APPLICATION_SETTINGS,
    ...((row?.value as object | undefined) ?? {}),
  } as typeof DEFAULT_APPLICATION_SETTINGS;
  const cutoff = (days: number) => new Date(now.getTime() - days * 24 * 3600_000);
  const result: RetentionResult = {
    conversationsDeleted: 0,
    researchRunsDeleted: 0,
    auditLogsDeleted: 0,
  };

  if (settings.conversationRetentionDays) {
    const deleted = await ctx.db
      .delete(conversations)
      .where(lt(conversations.updatedAt, cutoff(settings.conversationRetentionDays)))
      .returning({ id: conversations.id });
    result.conversationsDeleted = deleted.length;
  }
  if (settings.researchRunRetentionDays) {
    const deleted = await ctx.db
      .delete(researchRuns)
      .where(lt(researchRuns.startedAt, cutoff(settings.researchRunRetentionDays)))
      .returning({ id: researchRuns.id });
    result.researchRunsDeleted = deleted.length;
  }
  if (settings.auditLogRetentionDays) {
    const deleted = await ctx.db
      .delete(auditLogs)
      .where(lt(auditLogs.createdAt, cutoff(settings.auditLogRetentionDays)))
      .returning({ id: auditLogs.id });
    result.auditLogsDeleted = deleted.length;
  }
  if (result.conversationsDeleted + result.researchRunsDeleted + result.auditLogsDeleted > 0) {
    await ctx.db.insert(auditLogs).values({
      action: 'retention.cleanup',
      actorName: 'worker',
      details: { ...result },
    });
  }
  return result;
}

export interface DueSyncResult {
  synced: number;
  queued: number;
  failed: number;
}

/**
 * Synchronises website knowledge sources whose sync interval has elapsed and queues changed pages
 * for ingestion.
 */
export async function runDueWebsiteSyncs(
  ctx: JobContext,
  ingestion: IngestionContext,
  enqueue: (job: { versionId: string; runId: string }) => Promise<void>,
): Promise<DueSyncResult> {
  const now = ctx.now?.() ?? new Date();
  const sources = await ctx.db
    .select()
    .from(knowledgeSources)
    .where(
      and(
        eq(knowledgeSources.type, 'website'),
        eq(knowledgeSources.enabled, true),
        isNotNull(knowledgeSources.syncIntervalHours),
      ),
    );
  const due = sources.filter(
    (s) =>
      !s.lastSyncedAt ||
      now.getTime() - s.lastSyncedAt.getTime() >= (s.syncIntervalHours ?? 0) * 3600_000,
  );
  const result: DueSyncResult = { synced: 0, queued: 0, failed: 0 };
  for (const source of due) {
    try {
      const sync = await syncWebsiteSource(
        ingestion,
        source.id,
        ctx.policy,
        ctx.fetchOverride ? { fetch: ctx.fetchOverride } : {},
      );
      for (const job of sync.toIngest) await enqueue(job);
      result.synced++;
      result.queued += sync.toIngest.length;
    } catch (error) {
      result.failed++;
      ctx.logger.warn({ sourceId: source.id, err: error }, 'Website sync failed');
    }
  }
  return result;
}
