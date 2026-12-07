import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pino } from 'pino';
import {
  APPLICATION_SETTINGS_KEY,
  applicationSettings,
  auditLogs,
  conversations,
  createDatabase,
  eq,
  mcpServers,
  seedReferenceData,
  users,
  type DatabaseHandle,
} from '@atlas365/database';
import { startFakeMcpServer, type FakeMcpServer } from '../../../tests/support/fake-mcp-server.js';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { knowledgeSources } from '@atlas365/database';
import { MemoryStorage } from '@atlas365/knowledge-engine';
import { runDueWebsiteSyncs, runMcpHealthCheck, runRetentionCleanup } from './jobs.js';

describe('worker jobs', () => {
  let h: DatabaseHandle;
  let mcp: FakeMcpServer;
  const logger = pino({ level: 'silent' });

  beforeAll(async () => {
    mcp = await startFakeMcpServer({ docs: [] });
    h = await createDatabase({ driver: 'pglite' });
    await h.migrate();
    await seedReferenceData(h.db, { microsoftLearnEndpoint: mcp.url });
  });
  afterAll(async () => {
    await h.close();
    await mcp.close();
  });

  it('records MCP server health without changing the tool allowlist', async () => {
    const ctx = {
      db: h.db,
      logger,
      policy: { privateHostAllowlist: ['127.0.0.1'] },
      secretBox: null,
    };
    expect(await runMcpHealthCheck(ctx)).toEqual({ checked: 1, failed: 0 });
    const [ok] = await h.db.select().from(mcpServers);
    expect(ok).toMatchObject({ status: 'connected', lastError: null });
    expect(ok!.lastConnectedAt).toBeInstanceOf(Date);

    mcp.setFailing(true);
    expect(await runMcpHealthCheck(ctx)).toEqual({ checked: 1, failed: 1 });
    const [bad] = await h.db.select().from(mcpServers);
    expect(bad!.status).toBe('error');
    expect(bad!.lastConnectedAt).toEqual(ok!.lastConnectedAt); // last *successful* connection retained
    mcp.setFailing(false);
  });

  it('applies conversation retention and records an audit entry', async () => {
    const [user] = await h.db
      .insert(users)
      .values({ authProvider: 'development', subject: 'u', displayName: 'U' })
      .returning();
    const old = new Date(Date.now() - 40 * 24 * 3600_000);
    await h.db.insert(conversations).values([
      { ownerId: user!.id, title: 'old', profileKey: 'general', updatedAt: old, createdAt: old },
      { ownerId: user!.id, title: 'new', profileKey: 'general' },
    ]);
    const ctx = { db: h.db, logger, policy: { privateHostAllowlist: [] }, secretBox: null };

    // Retention disabled by default for conversations.
    expect((await runRetentionCleanup(ctx)).conversationsDeleted).toBe(0);

    await h.db
      .update(applicationSettings)
      .set({
        value: {
          conversationRetentionDays: 30,
          researchRunRetentionDays: 365,
          auditLogRetentionDays: 730,
          redactSecretsBeforeAi: true,
          defaultProfileKey: 'general',
        },
      })
      .where(eq(applicationSettings.key, APPLICATION_SETTINGS_KEY));
    expect((await runRetentionCleanup(ctx)).conversationsDeleted).toBe(1);
    const remaining = await h.db.select().from(conversations);
    expect(remaining.map((c) => c.title)).toEqual(['new']);
    const audit = await h.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'retention.cleanup'));
    expect(audit).toHaveLength(1);
  });

  it('synchronises website sources whose interval has elapsed', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/robots.txt') return res.writeHead(404).end();
      res
        .writeHead(200, { 'content-type': 'text/html' })
        .end(
          '<html><body><main><h2>Runbook</h2><p>Restart the connector.</p></main></body></html>',
        );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/runbook`;
      await h.db.insert(knowledgeSources).values({
        name: 'Wiki',
        type: 'website',
        category: 'internal-knowledge',
        websiteUrls: [url],
        syncIntervalHours: 24,
      });
      await h.db.insert(knowledgeSources).values({
        name: 'Manual',
        type: 'website',
        category: 'internal-knowledge',
        websiteUrls: [url],
        syncIntervalHours: null,
      });
      const ctx = {
        db: h.db,
        logger,
        policy: { privateHostAllowlist: ['127.0.0.1'] },
        secretBox: null,
      };
      const ingestion = {
        db: h.db,
        storage: new MemoryStorage(),
        resolveEmbedder: async () => ({ embedder: null, reason: 'none' }),
      };
      const queued: string[] = [];
      const enqueue = async (job: { versionId: string }) => {
        queued.push(job.versionId);
      };
      expect(await runDueWebsiteSyncs(ctx, ingestion, enqueue)).toEqual({
        synced: 1,
        queued: 1,
        failed: 0,
      });
      expect(queued).toHaveLength(1);
      // Not due again until the interval has elapsed.
      expect(await runDueWebsiteSyncs(ctx, ingestion, enqueue)).toEqual({
        synced: 0,
        queued: 0,
        failed: 0,
      });
      const later = { ...ctx, now: () => new Date(Date.now() + 25 * 3600_000) };
      expect(await runDueWebsiteSyncs(later, ingestion, enqueue)).toEqual({
        synced: 1,
        queued: 0,
        failed: 0,
      }); // unchanged content
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
