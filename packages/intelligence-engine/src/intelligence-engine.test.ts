import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDatabase,
  eq,
  intelligenceItemVersions,
  intelligenceItems,
  intelligenceSources,
  notifications,
  seedReferenceData,
  type DatabaseHandle,
} from '@atlas365/database';
import {
  detectItemFlags,
  htmlToText,
  msrcDocumentUrls,
  parseGithubReleases,
  parseM365Roadmap,
  parseMsrcCvrf,
  parseRss,
  parseWhatsNewMarkdown,
} from './parsers.js';
import {
  dueIntelligenceSources,
  syncIntelligenceSource,
  type IntelligenceContext,
} from './sync.js';

const roadmapItem = (overrides: Record<string, unknown> = {}) => ({
  id: 500001,
  title: 'Microsoft Entra: Passkeys in Authenticator',
  description: '<p>Users can sign in with <b>passkeys</b>.</p>',
  moreInfoLink: null,
  publicDisclosureAvailabilityDate: 'March CY2027',
  publicPreviewDate: 'January CY2027',
  created: '2026-11-01T10:00:00',
  modified: '2026-11-02T10:00:00',
  status: 'In development',
  tagsContainer: {
    products: [{ tagName: 'Microsoft Entra' }],
    releasePhase: [{ tagName: 'Preview' }],
  },
  ...overrides,
});

describe('feed parsers', () => {
  it('parses the Microsoft 365 Roadmap with official deep links and planned dates', () => {
    const [item] = parseM365Roadmap([roadmapItem()]);
    expect(item).toMatchObject({
      externalId: '500001',
      summary: 'Users can sign in with passkeys.',
      url: 'https://www.microsoft.com/microsoft-365/roadmap?filters=&searchterms=500001',
      products: ['Microsoft Entra'],
      releasePhases: ['Preview'],
      plannedDate: 'Preview: January CY2027 · GA: March CY2027',
    });
    expect(item!.publishedAt?.toISOString()).toBe('2026-11-01T10:00:00.000Z');
    expect(() => parseM365Roadmap({})).toThrow();
  });

  it('parses RSS with fallback links, GitHub releases and HTML entities', () => {
    const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>
      <item><guid isPermaLink="false">g1</guid><title>Identity</title><description>&lt;div&gt;Added &lt;a href="https://learn.microsoft.com/graph/x"&gt;x&lt;/a&gt;&lt;/div&gt;</description><pubDate>Tue, 10 Nov 2026 18:00:25 Z</pubDate><category>beta</category></item>
      <item><guid>g2</guid><title>Mail &amp; calendar</title><description>No link</description></item></channel></rss>`;
    const items = parseRss(rss, 10, 'https://developer.microsoft.com/graph/changelog');
    expect(items.map((i) => [i.externalId, i.title, i.url])).toEqual([
      ['g1', 'Identity', 'https://learn.microsoft.com/graph/x'],
      ['g2', 'Mail & calendar', 'https://developer.microsoft.com/graph/changelog'],
    ]);
    const releases = parseGithubReleases([
      {
        id: 1,
        name: 'v1.6.0',
        html_url: 'https://github.com/x',
        published_at: '2026-10-22T22:59:02Z',
        body: 'Notes',
      },
      { id: 2, draft: true },
    ]);
    expect(releases).toHaveLength(1);
    expect(htmlToText('a &amp; b &#x27;c&#39;')).toBe("a & b 'c'");
  });

  it("parses What's New pages with sub-headings or bullet lists", () => {
    const headings = parseWhatsNewMarkdown(
      '# What is new\n\n## November 2026\n\n### Public Preview - Hard deletion protection\n\n**Type:** New feature**Service category:** Backup\n\nProtects objects.\n\n## October 2026\n\n### General Availability - Something\n\nText',
      'https://learn.microsoft.com/entra/fundamentals/whats-new',
    );
    expect(headings.map((i) => [i.title, i.status, i.products[0], i.plannedDate])).toEqual([
      ['Public Preview - Hard deletion protection', 'New feature', 'Backup', 'November 2026'],
      ['General Availability - Something', null, undefined, 'October 2026'],
    ]);
    expect(headings[0]!.publishedAt?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    const bullets = parseWhatsNewMarkdown(
      '## November 2026\n\n- (Preview) **Alert grouping**: Configure grouping.\n- **Domain filter**: Filter devices.',
      'https://learn.microsoft.com/defender-xdr/whats-new',
    );
    expect(bullets.map((i) => [i.title, i.releasePhases])).toEqual([
      ['Alert grouping', ['Preview']],
      ['Domain filter', []],
    ]);
    // Section headings that are not periods (Intune: "## Notices") are not planned dates.
    const notices = parseWhatsNewMarkdown(
      '## Week of October 26, 2026 (Service release 2610)\n\n### Device enrollment\n\nText\n\n## Notices\n\n### Plan for change: macOS 15\n\nText',
      'https://learn.microsoft.com/intune/intune-service/fundamentals/whats-new',
    );
    expect(notices.map((i) => [i.title, i.plannedDate])).toEqual([
      ['Device enrollment', 'Week of October 26, 2026 (Service release 2610)'],
      ['Plan for change: macOS 15', null],
    ]);
  });

  it('parses MSRC CVRF documents and keeps only matching products', () => {
    const updates = {
      value: [
        {
          CvrfUrl: 'https://api.msrc.microsoft.com/cvrf/v3.0/cvrf/2026-Nov',
          InitialReleaseDate: '2026-11-10T00:00:00Z',
        },
        { CvrfUrl: 'https://evil.example/x', InitialReleaseDate: '2027-01-01T00:00:00Z' },
      ],
    };
    expect(msrcDocumentUrls(updates, 5)).toEqual([
      'https://api.msrc.microsoft.com/cvrf/v3.0/cvrf/2026-Nov',
    ]);
    const doc = {
      ProductTree: {
        FullProductName: [
          { ProductID: '1', Value: 'Microsoft Exchange Server 2019' },
          { ProductID: '2', Value: 'Windows 11' },
        ],
      },
      Vulnerability: [
        {
          CVE: 'CVE-2026-1',
          Title: { Value: 'Exchange RCE' },
          Threats: [{ Type: 3, Description: { Value: 'Critical' } }],
          ProductStatuses: [{ ProductID: ['1'] }],
          RevisionHistory: [{ Date: '2026-11-10T08:00:00Z' }],
        },
        {
          CVE: 'CVE-2026-2',
          Title: { Value: 'Windows bug' },
          ProductStatuses: [{ ProductID: ['2'] }],
        },
      ],
    };
    const items = parseMsrcCvrf(doc, /Exchange/i);
    expect(items).toEqual([
      expect.objectContaining({
        externalId: 'CVE-2026-1',
        severity: 'Critical',
        url: 'https://msrc.microsoft.com/update-guide/vulnerability/CVE-2026-1',
        products: ['Microsoft Exchange Server 2019'],
      }),
    ]);
    expect(detectItemFlags(items[0]!)).toContain('critical');
  });

  it('detects lifecycle flags', () => {
    const [item] = parseM365Roadmap([
      roadmapItem({
        title: 'Retirement of legacy MFA policies',
        tagsContainer: { releasePhase: [{ tagName: 'General Availability' }] },
      }),
    ]);
    expect(detectItemFlags(item!).sort()).toEqual(['deprecation', 'general-availability']);
  });
});

describe('intelligence synchronisation', () => {
  let h: DatabaseHandle;
  let feed: unknown[];
  let failing = false;
  let ctx: IntelligenceContext;
  let sourceId: string;
  let clock = new Date('2026-12-01T00:00:00Z');

  beforeAll(async () => {
    h = await createDatabase({ driver: 'pglite' });
    await h.migrate();
    await seedReferenceData(h.db, {
      microsoftLearnEndpoint: 'https://learn.microsoft.com/api/mcp',
    });
    const [source] = await h.db
      .select()
      .from(intelligenceSources)
      .where(eq(intelligenceSources.key, 'm365-roadmap'));
    sourceId = source!.id;
    expect(source!.enabled).toBe(false); // seeded disabled
    ctx = {
      db: h.db,
      fetcher: {
        json: async () => {
          if (failing) throw new Error('HTTP 503 from www.microsoft.com');
          return feed;
        },
        text: async () => '',
      },
      fetchLearnPage: async () => '',
      now: () => clock,
    };
  });
  afterAll(async () => h.close());

  it('records a baseline without notifications', async () => {
    feed = [roadmapItem(), roadmapItem({ id: 500002, title: 'Teams: new meeting recap' })];
    const result = await syncIntelligenceSource(ctx, sourceId);
    expect(result).toMatchObject({ fetched: 2, created: 2, notifications: 0 });
    const [source] = await h.db
      .select()
      .from(intelligenceSources)
      .where(eq(intelligenceSources.id, sourceId));
    expect(source!.baselineCompletedAt).not.toBeNull();
    const [item] = await h.db
      .select()
      .from(intelligenceItems)
      .where(eq(intelligenceItems.externalId, '500001'));
    expect(item!.domains).toContain('entra-id');
  });

  it('detects changes with field-level history and notifies relevant ones', async () => {
    clock = new Date('2026-12-02T00:00:00Z');
    feed = [
      roadmapItem({ status: 'Rolling out', modified: '2026-12-01T10:00:00' }),
      roadmapItem({ id: 500002, title: 'Teams: new meeting recap' }),
      roadmapItem({
        id: 500003,
        title: 'Exchange Online: retirement of Basic authentication for SMTP AUTH',
      }),
    ];
    const result = await syncIntelligenceSource(ctx, sourceId);
    expect(result).toMatchObject({ created: 1, changed: 1, unchanged: 1, notifications: 2 });
    const [item] = await h.db
      .select()
      .from(intelligenceItems)
      .where(eq(intelligenceItems.externalId, '500001'));
    expect(item!.version).toBe(2);
    const versions = await h.db
      .select()
      .from(intelligenceItemVersions)
      .where(eq(intelligenceItemVersions.itemId, item!.id));
    const v2 = versions.find((v) => v.version === 2)!;
    expect(v2.changes).toEqual([
      { field: 'status', from: 'In development', to: 'Rolling out' },
      { field: 'modifiedAt', from: '2026-11-02T10:00:00.000Z', to: '2026-12-01T10:00:00.000Z' },
    ]);
    const notes = await h.db.select().from(notifications);
    expect(notes.map((n) => n.kind).sort()).toEqual(['deprecation', 'item-changed']);
  });

  it('marks items missing from a full snapshot as removed and restores them when they return', async () => {
    feed = [roadmapItem({ status: 'Rolling out', modified: '2026-12-01T10:00:00' })];
    expect((await syncIntelligenceSource(ctx, sourceId)).removed).toBe(2);
    const removed = await h.db
      .select()
      .from(intelligenceItems)
      .where(eq(intelligenceItems.externalId, '500002'));
    expect(removed[0]!.removedAt).not.toBeNull();
    feed = [
      roadmapItem({ status: 'Rolling out', modified: '2026-12-01T10:00:00' }),
      roadmapItem({ id: 500002, title: 'Teams: new meeting recap' }),
    ];
    await syncIntelligenceSource(ctx, sourceId);
    const back = await h.db
      .select()
      .from(intelligenceItems)
      .where(eq(intelligenceItems.externalId, '500002'));
    expect(back[0]!.removedAt).toBeNull();
    expect(back[0]!.version).toBe(1);
  });

  it('records failures once and reports due sources', async () => {
    failing = true;
    await expect(syncIntelligenceSource(ctx, sourceId)).rejects.toThrow(/503/);
    await expect(syncIntelligenceSource(ctx, sourceId)).rejects.toThrow(/503/);
    failing = false;
    const failures = (await h.db.select().from(notifications)).filter(
      (n) => n.kind === 'source-failure',
    );
    expect(failures).toHaveLength(1);
    const [source] = await h.db
      .select()
      .from(intelligenceSources)
      .where(eq(intelligenceSources.id, sourceId));
    expect(source).toMatchObject({
      lastSyncStatus: 'failed',
      lastError: expect.stringContaining('503'),
    });
    expect(await dueIntelligenceSources(h.db)).toHaveLength(0); // all seeded sources are disabled
    await h.db
      .update(intelligenceSources)
      .set({ enabled: true })
      .where(eq(intelligenceSources.id, sourceId));
    expect(
      (await dueIntelligenceSources(h.db, new Date(clock.getTime() + 25 * 3600_000))).map(
        (s) => s.key,
      ),
    ).toEqual(['m365-roadmap']);
  });
});
