import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Document, HeadingLevel, Packer, Paragraph } from 'docx';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  createDatabase,
  documentChunks,
  documentEmbeddings,
  documentVersions,
  documents,
  eq,
  knowledgeSources,
  syncHistory,
  aiProviders,
  aiModels,
  type DatabaseHandle,
} from '@atlas365/database';
import { fakeEmbedding } from '../../../tests/support/fake-openai-server.js';
import { chunkBlocks } from './chunking.js';
import { extractDocument, markdownToBlocks } from './extraction.js';
import {
  ingestDocumentVersion,
  registerDocumentVersion,
  type Embedder,
  type IngestionContext,
} from './ingestion.js';
import { hybridSearch, toTsQueryText } from './search.js';
import { MemoryStorage } from './storage.js';
import { WebsiteFetchError, fetchApprovedPage } from './website.js';

async function makePdf(pages: string[][]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Access Policy');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = pdf.addPage([595, 842]);
    lines.forEach((line, i) => page.drawText(line, { x: 50, y: 790 - i * 18, size: 11, font }));
  }
  return pdf.save();
}

async function makeDocx(): Promise<Uint8Array> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: 'Tenant Hardening Standard', heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ text: 'Privileged access', heading: HeadingLevel.HEADING_2 }),
          new Paragraph('All administrators must use phishing-resistant authentication.'),
          new Paragraph({ text: 'Guest access', heading: HeadingLevel.HEADING_2 }),
          new Paragraph('Guests are reviewed every quarter with access reviews.'),
        ],
      },
    ],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}

describe('extraction', () => {
  it('extracts PDF text per page with numbered headings and metadata', async () => {
    const pdf = await makePdf([
      ['1 Introduction', 'This policy applies to all tenants.'],
      [
        '2 Access control',
        'Administrators use separate accounts.',
        '2.1 Emergency access',
        'Two break glass accounts are kept.',
      ],
    ]);
    const doc = await extractDocument(pdf, 'policy.pdf');
    expect(doc.format).toBe('pdf');
    expect(doc.pageCount).toBe(2);
    expect(doc.title).toBe('Access Policy');
    const headings = doc.blocks
      .filter((b) => b.kind === 'heading')
      .map((b) => `${b.page}:${b.text}`);
    expect(headings).toEqual(['1:1 Introduction', '2:2 Access control', '2:2.1 Emergency access']);
  });

  it('extracts Word documents with their heading structure', async () => {
    const doc = await extractDocument(await makeDocx(), 'standard.docx');
    expect(doc.title).toBe('Tenant Hardening Standard');
    const chunks = chunkBlocks(doc.blocks);
    expect(chunks.map((c) => c.headingPath)).toEqual([
      'Tenant Hardening Standard > Privileged access',
      'Tenant Hardening Standard > Guest access',
    ]);
  });

  it('converts HTML and JSON, and rejects unsupported or invalid content', async () => {
    const html = new TextEncoder().encode(
      '<html><head><title>Runbook</title><script>alert(1)</script></head><body><nav>menu</nav><main><h2>Steps</h2><p>Do the thing.</p></main></body></html>',
    );
    const h = await extractDocument(html, 'page.html');
    expect(h.title).toBe('Runbook');
    expect(JSON.stringify(h.blocks)).not.toContain('alert');
    expect(JSON.stringify(h.blocks)).not.toContain('menu');
    const j = await extractDocument(
      new TextEncoder().encode(
        JSON.stringify([{ displayName: 'CA001 Require MFA', state: 'enabled' }]),
      ),
      'ca.json',
    );
    expect(j.blocks.some((b) => b.kind === 'heading' && b.text === 'CA001 Require MFA')).toBe(true);
    await expect(extractDocument(new Uint8Array([1, 2]), 'x.exe')).rejects.toThrow(/Unsupported/);
    await expect(extractDocument(new TextEncoder().encode('{bad'), 'x.json')).rejects.toThrow(
      /not valid JSON/,
    );
    await expect(extractDocument(new Uint8Array([0xff, 0xfe, 0xfd]), 'x.md')).rejects.toThrow(
      /UTF-8/,
    );
  });
});

describe('chunking', () => {
  it('keeps controls together with their explanation and never merges two controls', () => {
    const { blocks } = markdownToBlocks(
      [
        '# Catalog',
        '## AC-2 Account Management',
        'Manage accounts.',
        'Review them.',
        '## AC-3 Access Enforcement',
        'Enforce approved authorizations.',
      ].join('\n\n'),
    );
    const chunks = chunkBlocks(blocks, { knownControlIds: new Set(['AC-2', 'AC-3']) });
    expect(chunks.map((c) => [c.controlId, c.text])).toEqual([
      ['AC-2', 'Manage accounts.\n\nReview them.'],
      ['AC-3', 'Enforce approved authorizations.'],
    ]);
  });

  it('detects control identifiers in framework documents without inventing them', () => {
    const { blocks } = markdownToBlocks(
      '## 9.2.3 Beheer van speciale bevoegdheden\n\nToewijzing van speciale bevoegdheden wordt beperkt.\n\n## Inleiding\n\nGeen control hier.',
    );
    const chunks = chunkBlocks(blocks, { detectControlIds: true });
    expect(chunks.map((c) => c.controlId)).toEqual(['9.2.3', null]);
    expect(chunks[0]!.language).toBe('nl');
  });

  it('splits long sections at paragraph boundaries and records page ranges', () => {
    const blocks = [
      { kind: 'heading' as const, level: 2, text: 'Long', page: 1 },
      ...Array.from({ length: 6 }, (_, i) => ({
        kind: 'text' as const,
        text: `Paragraph ${i} `.repeat(60),
        page: i + 1,
      })),
    ];
    const chunks = chunkBlocks(blocks, { targetChars: 1500, maxChars: 2000 });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.text.length <= 2000)).toBe(true);
    expect(chunks.every((c) => c.headingPath === 'Long')).toBe(true);
    expect(chunks[0]!.pageFrom).toBe(1);
    expect(chunks.at(-1)!.pageTo).toBe(6);
  });
});

describe('ingestion and hybrid search', () => {
  let h: DatabaseHandle;
  let ctx: IngestionContext;
  let sourceId: string;
  let modelId: string;
  let embedder: Embedder;
  const storage = new MemoryStorage();

  beforeAll(async () => {
    h = await createDatabase({ driver: 'pglite' });
    await h.migrate();
    const [p] = await h.db
      .insert(aiProviders)
      .values({ name: 'p', type: 'openai-compatible', endpoint: 'https://x', authType: 'none' })
      .returning();
    const [m] = await h.db
      .insert(aiModels)
      .values({
        providerId: p!.id,
        displayName: 'emb',
        deploymentName: 'emb',
        purpose: 'embedding',
      })
      .returning();
    modelId = m!.id;
    embedder = { modelId, embed: async (texts) => texts.map((t) => fakeEmbedding(t)) };
    const [s] = await h.db
      .insert(knowledgeSources)
      .values({
        name: 'Policies',
        type: 'upload',
        category: 'organisation-policy',
        classification: 'internal',
      })
      .returning();
    sourceId = s!.id;
    ctx = { db: h.db, storage, resolveEmbedder: async () => ({ embedder, reason: null }) };
  });
  afterAll(async () => h.close());

  const md = (text: string) => new TextEncoder().encode(text);
  const register = (data: Uint8Array, uri = 'policy.md') =>
    registerDocumentVersion(ctx, {
      sourceId,
      title: 'Privileged access policy',
      originalUri: uri,
      fileName: uri,
      data,
      mediaType: 'text/markdown',
      classification: 'internal',
      createdBy: null,
      trigger: 'upload',
      publishedAt: '2026-01-15',
    });

  it('indexes a document with chunks and embeddings, and detects duplicates', async () => {
    const reg = await register(
      md(
        '# Privileged access policy\n\n## Break glass\n\nKeep two emergency access accounts excluded from Conditional Access.\n\n## Admin workstations\n\nAdministrators use privileged access workstations managed by Intune.',
      ),
    );
    expect(reg.status).toBe('created');
    const outcome = await ingestDocumentVersion(ctx, reg.versionId, reg.runId);
    expect(outcome).toMatchObject({ status: 'indexed', chunks: 2, embedded: 2 });
    const [doc] = await h.db.select().from(documents).where(eq(documents.id, reg.documentId));
    expect(doc).toMatchObject({ status: 'indexed', currentVersionId: reg.versionId });
    expect(
      await storage.get(
        `documents/${reg.documentId}/v1-${(await h.db.select().from(documentVersions))[0]!.contentHash.slice(0, 16)}.md`,
      ),
    ).toBeTruthy();
    const [run] = await h.db.select().from(syncHistory).where(eq(syncHistory.id, reg.runId));
    expect(run).toMatchObject({ status: 'succeeded', stats: { chunks: 2, embedded: 2, pages: 0 } });

    const dup = await register(
      md(
        '# Privileged access policy\n\n## Break glass\n\nKeep two emergency access accounts excluded from Conditional Access.\n\n## Admin workstations\n\nAdministrators use privileged access workstations managed by Intune.',
      ),
    );
    expect(dup.status).toBe('unchanged');
  });

  it('finds content with hybrid search (full-text and semantic) and respects filters', async () => {
    const result = await hybridSearch(
      h.db,
      'emergency access accounts conditional access',
      { categories: ['organisation-policy'] },
      5,
      embedder,
    );
    expect(result.semantic).toBe(true);
    expect(result.hits[0]!.headingPath).toContain('Break glass');
    expect(result.hits[0]!.matchedBy.sort()).toEqual(['full-text', 'semantic']);
    expect(result.hits[0]!.category).toBe('organisation-policy');

    const ftsOnly = await hybridSearch(
      h.db,
      'privileged access workstations',
      {},
      5,
      null,
      'No embedding model configured',
    );
    expect(ftsOnly).toMatchObject({ semantic: false, notice: 'No embedding model configured' });
    expect(ftsOnly.hits[0]!.headingPath).toContain('Admin workstations');

    expect(
      (
        await hybridSearch(
          h.db,
          'emergency access',
          { categories: ['internal-knowledge'] },
          5,
          embedder,
        )
      ).hits,
    ).toHaveLength(0);
    expect(
      (await hybridSearch(h.db, 'emergency access', { classifications: ['public'] }, 5, embedder))
        .hits,
    ).toHaveLength(0);
    expect(toTsQueryText('Hoe werkt  PIM? (AC-2)')).toBe('hoe | werkt | pim | ac');
  });

  it('versions documents: a new version supersedes the old one, which is retained', async () => {
    const reg = await register(
      md('# Privileged access policy\n\n## Break glass\n\nKeep three emergency access accounts.'),
    );
    expect(reg).toMatchObject({ status: 'created', versionNumber: 2 });
    await ingestDocumentVersion(ctx, reg.versionId, reg.runId);
    const versions = await h.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, reg.documentId));
    expect(versions.map((v) => [v.versionNumber, v.status]).sort()).toEqual([
      [1, 'superseded'],
      [2, 'indexed'],
    ]);
    const hits = (await hybridSearch(h.db, 'emergency access accounts', {}, 10, embedder)).hits;
    expect(hits.every((x) => x.versionId === reg.versionId)).toBe(true);
    expect(hits[0]!.text).toContain('three');
  });

  it('records failures, keeps the previous version searchable and supports retry', async () => {
    const reg = await register(md(''), 'empty.md');
    const failed = await ingestDocumentVersion(ctx, reg.versionId, reg.runId);
    expect(failed.status).toBe('failed');
    const [v] = await h.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, reg.versionId));
    expect(v).toMatchObject({ status: 'failed', attempts: 1 });
    const [run] = await h.db.select().from(syncHistory).where(eq(syncHistory.id, reg.runId));
    expect(run!.status).toBe('failed');
    await ingestDocumentVersion(ctx, reg.versionId, null);
    const [again] = await h.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, reg.versionId));
    expect(again!.attempts).toBe(2);
  });

  it('indexes full-text only when no embedder is permitted', async () => {
    const restricted: IngestionContext = {
      ...ctx,
      resolveEmbedder: async () => ({
        embedder: null,
        reason: 'Provider not approved for internal content',
      }),
    };
    const reg = await registerDocumentVersion(restricted, {
      sourceId,
      title: 'Teams policy',
      originalUri: 'teams.md',
      fileName: 'teams.md',
      data: md('# Teams\n\nExternal access is limited to allowed domains.'),
      mediaType: 'text/markdown',
      classification: 'confidential',
      createdBy: null,
      trigger: 'upload',
    });
    const outcome = await ingestDocumentVersion(restricted, reg.versionId, reg.runId);
    expect(outcome).toMatchObject({
      status: 'indexed',
      embedded: 0,
      semanticNote: 'Provider not approved for internal content',
    });
    const chunks = await h.db
      .select()
      .from(documentChunks)
      .where(eq(documentChunks.documentId, reg.documentId));
    const embeddings = await h.db
      .select()
      .from(documentEmbeddings)
      .where(eq(documentEmbeddings.chunkId, chunks[0]!.id));
    expect(embeddings).toHaveLength(0);
  });
});

describe('approved website fetching', () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/robots.txt')
        return res
          .writeHead(200, { 'content-type': 'text/plain' })
          .end('User-agent: *\nDisallow: /private/\n');
      if (req.url === '/docs/page') {
        return res
          .writeHead(200, {
            'content-type': 'text/html',
            'last-modified': 'Wed, 01 Jul 2026 10:00:00 GMT',
          })
          .end(
            '<html><head><title>Guide</title></head><body><main><h2>Setup</h2><p>Configure it.</p></main></body></html>',
          );
      }
      if (req.url === '/file.zip')
        return res.writeHead(200, { 'content-type': 'application/zip' }).end('PK');
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));
  const policy = { privateHostAllowlist: ['127.0.0.1'] };

  it('fetches allowed pages as markdown with last-modified date', async () => {
    const page = await fetchApprovedPage(`${base}/docs/page`, policy);
    expect(page.title).toBe('Guide');
    expect(page.markdown).toContain('## Setup');
    expect(page.lastModified?.toISOString()).toBe('2026-07-01T10:00:00.000Z');
  });

  it('respects robots.txt and rejects unsupported content', async () => {
    await expect(fetchApprovedPage(`${base}/private/x`, policy)).rejects.toMatchObject({
      reason: 'robots-disallowed',
    });
    await expect(fetchApprovedPage(`${base}/file.zip`, policy)).rejects.toBeInstanceOf(
      WebsiteFetchError,
    );
    await expect(
      fetchApprovedPage(`${base}/docs/page`, { privateHostAllowlist: [] }),
    ).rejects.toThrow();
  });
});
