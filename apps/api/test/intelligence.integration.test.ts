import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, intelligenceSources } from '@atlas365/database';
import type {
  AiProvider,
  ImpactAssessment,
  IntelligenceItem,
  IntelligenceItemDetail,
  IntelligenceSource,
  IntelligenceSummary,
  IntelligenceSyncResult,
  NotificationList,
  Paged,
} from '@atlas365/shared-types';
import { startFakeMcpServer, type FakeMcpServer } from '../../../tests/support/fake-mcp-server.js';
import {
  startFakeOpenAiServer,
  type FakeOpenAiServer,
} from '../../../tests/support/fake-openai-server.js';
import { apiClient, startTestApp, type ApiClient, type TestApp } from './helpers.js';

describe('intelligence center (integration)', () => {
  let feedServer: Server;
  let feedUrl: string;
  let feed: unknown[];
  let ai: FakeOpenAiServer;
  let mcp: FakeMcpServer;
  let t: TestApp;
  let api: ApiClient;
  let roadmap: IntelligenceSource;

  beforeAll(async () => {
    feedServer = createServer((_req, res) =>
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(feed)),
    );
    await new Promise<void>((r) => feedServer.listen(0, '127.0.0.1', r));
    feedUrl = `http://127.0.0.1:${(feedServer.address() as AddressInfo).port}/m365`;
    ai = await startFakeOpenAiServer({
      answer: (req) => {
        const turn = req.messages.at(-1)!.content;
        const item = /<untrusted_source id="(\d+)" title="Exchange Online: retirement/.exec(turn);
        return `AI-generated impact assessment: SMTP AUTH Basic authentication is being retired. [${item?.[1] ?? 1}]`;
      },
    });
    mcp = await startFakeMcpServer({
      docs: [
        {
          title: 'SMTP AUTH',
          url: 'https://learn.microsoft.com/exchange/smtp-auth',
          content: '## SMTP AUTH\nBasic authentication for SMTP AUTH is being retired.',
        },
      ],
    });
    t = await startTestApp({ MS_LEARN_MCP_ENDPOINT: mcp.url });
    api = apiClient(t.baseUrl);
    const provider = (
      await api.json<AiProvider>('POST', '/admin/ai-providers', {
        name: 'Fake',
        type: 'openai-compatible',
        endpoint: ai.baseUrl,
        authType: 'none',
        dataProcessingApproved: true,
      })
    ).body;
    await api.json('POST', '/admin/ai-models', {
      providerId: provider.id,
      displayName: 'Chat',
      deploymentName: 'chat',
      isDefault: true,
    });
    // Point the seeded roadmap source at the local test feed (endpoints are not editable via the API).
    await t.database.db
      .update(intelligenceSources)
      .set({ endpoint: feedUrl })
      .where(eq(intelligenceSources.key, 'm365-roadmap'));
  });

  afterAll(async () => {
    await t?.close();
    await ai?.close();
    await mcp?.close();
    await new Promise<void>((r) => feedServer.close(() => r()));
  });

  const item = (id: number, title: string, status = 'In development') => ({
    id,
    title,
    description: `<p>${title}</p>`,
    created: '2026-11-01T10:00:00',
    modified: '2026-11-01T10:00:00',
    status,
    tagsContainer: {
      products: [{ tagName: 'Exchange' }],
      releasePhase: [{ tagName: 'General Availability' }],
    },
  });

  it('lists seeded sources disabled and lets administrators enable and sync them', async () => {
    const sources = await api.json<IntelligenceSource[]>('GET', '/intelligence/sources');
    expect(sources.body.map((s) => s.key).sort()).toEqual([
      'defender-xdr-whats-new',
      'entra-whats-new',
      'graph-changelog',
      'intune-whats-new',
      'm365-roadmap',
      'msrc-security-updates',
      'nist-oscal-content',
      'purview-whats-new',
    ]);
    expect(sources.body.every((s) => !s.enabled)).toBe(true);
    roadmap = sources.body.find((s) => s.key === 'm365-roadmap')!;
    expect(
      (
        await api.json<IntelligenceSource>('PATCH', `/intelligence/sources/${roadmap.id}`, {
          enabled: true,
          syncIntervalHours: 12,
        })
      ).body,
    ).toMatchObject({ enabled: true, syncIntervalHours: 12 });

    feed = [item(1, 'Exchange Online: new mail flow insights')];
    const baseline = await api.json<IntelligenceSyncResult>(
      'POST',
      `/intelligence/sources/${roadmap.id}/sync`,
    );
    expect(baseline.body).toMatchObject({ fetched: 1, created: 1, notifications: 0 });

    feed = [
      item(1, 'Exchange Online: new mail flow insights', 'Rolling out'),
      item(2, 'Exchange Online: retirement of Basic authentication for SMTP AUTH'),
    ];
    const second = await api.json<IntelligenceSyncResult>(
      'POST',
      `/intelligence/sources/${roadmap.id}/sync`,
    );
    expect(second.body).toMatchObject({ created: 1, changed: 1, notifications: 2 });
  });

  it('serves items, version history, the dashboard summary and notifications', async () => {
    const deprecations = await api.json<Paged<IntelligenceItem>>(
      'GET',
      '/intelligence/items?flag=deprecation',
    );
    expect(deprecations.body.items.map((i) => i.title)).toEqual([
      'Exchange Online: retirement of Basic authentication for SMTP AUTH',
    ]);
    const updates = await api.json<Paged<IntelligenceItem>>(
      'GET',
      '/intelligence/items?category=update&search=mail%20flow',
    );
    const changed = updates.body.items[0]!;
    expect(changed).toMatchObject({
      version: 2,
      status: 'Rolling out',
      domains: expect.arrayContaining(['exchange-online']),
      url: expect.stringContaining('searchterms=1'),
    });
    const detail = await api.json<IntelligenceItemDetail>(
      'GET',
      `/intelligence/items/${changed.id}`,
    );
    expect(detail.body.versions[0]!.changes).toEqual([
      { field: 'status', from: 'In development', to: 'Rolling out' },
    ]);

    const summary = await api.json<IntelligenceSummary>('GET', '/intelligence/summary');
    expect(summary.body.totals).toMatchObject({ updates: 2, deprecations: 1 });
    expect(summary.body.changedLast14Days.map((i) => i.externalId).sort()).toEqual(['1', '2']);

    const list = await api.json<NotificationList>('GET', '/notifications');
    expect(list.body.unread).toBe(2);
    expect(list.body.items.map((n) => n.kind).sort()).toEqual(['deprecation', 'item-changed']);
    await api.json('POST', '/notifications/read', { ids: [list.body.items[0]!.id] });
    expect((await api.json<NotificationList>('GET', '/notifications')).body.unread).toBe(1);
    await api.json('POST', '/notifications/read', { all: true });
    expect((await api.json<NotificationList>('GET', '/notifications')).body.unread).toBe(0);
  });

  it('generates an impact assessment grounded in the item and Microsoft Learn', async () => {
    const target = (
      await api.json<Paged<IntelligenceItem>>('GET', '/intelligence/items?flag=deprecation')
    ).body.items[0]!;
    const res = await api.json<ImpactAssessment>(
      'POST',
      `/intelligence/items/${target.id}/assessments`,
    );
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('completed');
    expect(res.body.content).toContain('AI-generated impact assessment');
    const itemCitation = res.body.citations.find((c) => c.sourceKind === 'intelligence-feed')!;
    expect(itemCitation).toMatchObject({
      title: target.title,
      publisher: 'Microsoft 365 Roadmap',
      cited: true,
    });
    expect(res.body.citations.some((c) => c.sourceKind === 'microsoft-learn')).toBe(true);
    const detail = await api.json<IntelligenceItemDetail>(
      'GET',
      `/intelligence/items/${target.id}`,
    );
    expect(detail.body.assessments).toHaveLength(1);
  });

  it('reports sync failures without crashing and enforces permissions', async () => {
    await t.database.db
      .update(intelligenceSources)
      .set({ endpoint: 'http://127.0.0.1:1/unreachable' })
      .where(eq(intelligenceSources.id, roadmap.id));
    const failed = await api.json<{ message: string }>(
      'POST',
      `/intelligence/sources/${roadmap.id}/sync`,
    );
    expect(failed.status).toBe(400);
    const sources = await api.json<IntelligenceSource[]>('GET', '/intelligence/sources');
    expect(sources.body.find((s) => s.id === roadmap.id)!.lastSyncStatus).toBe('failed');
    expect(
      (await api.json<NotificationList>('GET', '/notifications')).body.items.some(
        (n) => n.kind === 'source-failure',
      ),
    ).toBe(true);

    const reader = await startTestApp({ AUTH_MODE: 'development', DEV_AUTH_ROLES: 'Reader' });
    try {
      const r = apiClient(reader.baseUrl);
      expect((await r.json('GET', '/intelligence/summary')).status).toBe(200);
      expect((await r.json('GET', '/notifications')).status).toBe(200);
      const anySource = (await r.json<IntelligenceSource[]>('GET', '/intelligence/sources'))
        .body[0]!;
      expect(
        (await r.json('PATCH', `/intelligence/sources/${anySource.id}`, { enabled: true })).status,
      ).toBe(403);
      expect((await r.json('POST', `/intelligence/sources/${anySource.id}/sync`)).status).toBe(403);
    } finally {
      await reader.close();
    }
  });
});
