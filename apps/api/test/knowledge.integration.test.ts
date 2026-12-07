import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  AiModel,
  AiProvider,
  ComplianceControl,
  ComplianceFramework,
  ControlMapping,
  Conversation,
  DocumentDetail,
  ImportFrameworkVersionResult,
  IngestionRun,
  KnowledgeSearchResult,
  KnowledgeSource,
  Paged,
  SyncResult,
  UploadDocumentResult,
} from '@atlas365/shared-types';
import { startFakeMcpServer, type FakeMcpServer } from '../../../tests/support/fake-mcp-server.js';
import { startFakeS3Server } from '../../../tests/support/fake-s3-server.js';
import {
  startFakeOpenAiServer,
  type FakeOpenAiServer,
} from '../../../tests/support/fake-openai-server.js';
import { KnowledgeRuntime } from '../src/knowledge/knowledge-runtime.service.js';
import { apiClient, eventsOfType, startTestApp, type ApiClient, type TestApp } from './helpers.js';

const OSCAL = {
  catalog: {
    metadata: { title: 'Test NIST catalog', version: '5.2.0' },
    groups: [
      {
        title: 'Access Control',
        controls: [
          {
            id: 'ac-2',
            title: 'Account Management',
            props: [{ name: 'label', value: 'AC-2' }],
            parts: [
              {
                name: 'statement',
                prose:
                  'Manage system accounts, including emergency accounts, and disable inactive accounts.',
              },
            ],
          },
          {
            id: 'ia-2',
            title: 'Identification and Authentication',
            props: [{ name: 'label', value: 'IA-2' }],
            parts: [
              {
                name: 'statement',
                prose: 'Use multi-factor authentication for privileged accounts.',
              },
            ],
          },
        ],
      },
    ],
  },
};

describe('knowledge and compliance engines (integration)', () => {
  let ai: FakeOpenAiServer;
  let mcp: FakeMcpServer;
  let web: Server;
  let webBase: string;
  let t: TestApp;
  let api: ApiClient;
  let provider: AiProvider;
  let policySource: KnowledgeSource;
  let storageDir: string;
  const idle = () => t.app.get(KnowledgeRuntime).idle();

  const upload = async (
    fields: Record<string, string>,
    name: string,
    content: string | Uint8Array,
  ) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', new Blob([content]), name);
    const res = await fetch(`${t.baseUrl}/knowledge/documents`, { method: 'POST', body: form });
    return {
      status: res.status,
      body: (await res.json()) as UploadDocumentResult & { message?: unknown },
    };
  };
  const importVersion = async (
    frameworkId: string,
    fields: Record<string, string>,
    name: string,
    content: string,
  ) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', new Blob([content]), name);
    const res = await fetch(`${t.baseUrl}/compliance/frameworks/${frameworkId}/versions`, {
      method: 'POST',
      body: form,
    });
    return {
      status: res.status,
      body: (await res.json()) as ImportFrameworkVersionResult & { message?: unknown },
    };
  };

  beforeAll(async () => {
    // Cites the first NIST and organisation-policy sources it receives (to exercise the citation flow).
    ai = await startFakeOpenAiServer({
      answer: (req) => {
        const turn = req.messages.at(-1)!.content;
        const blocks = [
          ...turn.matchAll(/<untrusted_source id="(\d+)" title="([^"]*)" publisher="([^"]*)"/g),
        ];
        const nist = blocks.find((b) => b[2]!.startsWith('NIST'));
        const policy = blocks.find((b) => b[3] === 'Security policies');
        return [
          'Use two emergency access accounts. [1]',
          nist
            ? `NIST requires disabling inactive accounts (AC-2). [${nist[1]}]`
            : 'No NIST content.',
          policy
            ? `Our policy requires phishing-resistant MFA for admins. [${policy[1]}]`
            : 'No policy content.',
          'This also maps to BIO 9.9.9.',
        ].join('\n\n');
      },
      classify: () => ({
        intent: 'security',
        microsoft_related: true,
        compliance_relevant: true,
        needs_code_samples: false,
        domains: ['entra-id'],
        search_queries: ['emergency access accounts inactive accounts'],
        language: 'en',
      }),
    });
    mcp = await startFakeMcpServer({
      docs: [
        {
          title: 'Manage emergency access accounts',
          url: 'https://learn.microsoft.com/entra/emergency',
          content: '## Emergency\nCreate two emergency access accounts.',
        },
      ],
    });
    web = createServer((req, res) => {
      if (req.url === '/robots.txt')
        return res
          .writeHead(200, { 'content-type': 'text/plain' })
          .end('User-agent: *\nDisallow: /private\n');
      if (req.url === '/guide') {
        return res
          .writeHead(200, { 'content-type': 'text/html' })
          .end(
            '<html><head><title>Tenant guide</title></head><body><main><h2>Naming</h2><p>Groups use the prefix GRP-.</p></main></body></html>',
          );
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => web.listen(0, '127.0.0.1', r));
    webBase = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
    storageDir = mkdtempSync(join(tmpdir(), 'atlas365-storage-'));
    t = await startTestApp({ MS_LEARN_MCP_ENDPOINT: mcp.url, STORAGE_DIR: storageDir });
    api = apiClient(t.baseUrl);

    provider = (
      await api.json<AiProvider>('POST', '/admin/ai-providers', {
        name: 'Fake',
        type: 'openai-compatible',
        endpoint: ai.baseUrl,
        authType: 'none',
        dataProcessingApproved: true,
        allowAttachmentContent: false,
      })
    ).body;
    await api.json<AiModel>('POST', '/admin/ai-models', {
      providerId: provider.id,
      displayName: 'Chat',
      deploymentName: 'chat',
      isDefault: true,
    });
    const emb = await api.json<AiModel>('POST', '/admin/ai-models', {
      providerId: provider.id,
      displayName: 'Embeddings',
      deploymentName: 'emb',
      purpose: 'embedding',
    });
    expect(emb.body.purpose).toBe('embedding');
    const test = await api.json<{ ok: boolean; message: string }>(
      'POST',
      `/admin/ai-models/${emb.body.id}/test`,
    );
    expect(test.body).toMatchObject({ ok: true, message: expect.stringContaining('1536') });
    expect(
      (await api.json('PATCH', '/admin/settings', { embeddingModelId: emb.body.id })).status,
    ).toBe(200);
    // Chat model list never offers embedding models.
    const chatModels = await api.json<AiModel[]>('GET', '/assistant/models');
    expect(chatModels.body.map((m) => m.purpose)).toEqual(['chat']);
  });

  afterAll(async () => {
    await t?.close();
    await ai?.close();
    await mcp?.close();
    await new Promise<void>((r) => web.close(() => r()));
    rmSync(storageDir, { recursive: true, force: true });
  });

  it('uploads, ingests and versions documents; embeddings follow data-processing approval', async () => {
    const created = await api.json<KnowledgeSource>('POST', '/knowledge/sources', {
      name: 'Security policies',
      type: 'upload',
      category: 'organisation-policy',
      classification: 'internal',
    });
    expect(created.status).toBe(201);
    policySource = created.body;

    expect((await upload({ sourceId: policySource.id }, 'tool.exe', 'MZ')).status).toBe(400);
    const doc =
      '# Admin policy\n\n## Authentication\n\nAdministrators use phishing-resistant MFA and inactive accounts are disabled after 30 days.';
    const first = await upload(
      { sourceId: policySource.id, publishedAt: '2026-03-01' },
      'admin-policy.md',
      doc,
    );
    expect(first.status).toBe(201);
    expect(first.body.status).toBe('created');
    await idle();

    let detail = await api.json<DocumentDetail>(
      'GET',
      `/knowledge/documents/${first.body.document.id}`,
    );
    expect(detail.body.status).toBe('indexed');
    // Internal content: the provider is not approved for document content, so no embeddings are created.
    expect(detail.body.versions[0]).toMatchObject({
      status: 'indexed',
      chunkCount: 1,
      embeddedChunkCount: 0,
      publishedAt: '2026-03-01T00:00:00.000Z',
    });
    expect(
      ai.embeddingRequests.some((r) => r.input.some((i) => i.includes('phishing-resistant'))),
    ).toBe(false);
    const runs = await api.json<Paged<IngestionRun>>(
      'GET',
      `/knowledge/ingestion-runs?sourceId=${policySource.id}`,
    );
    expect(runs.body.items[0]).toMatchObject({
      status: 'succeeded',
      detail: expect.stringContaining('Full-text only'),
    });

    // Approve document content for the provider and re-index: embeddings are created.
    await api.json('PATCH', `/admin/ai-providers/${provider.id}`, { allowAttachmentContent: true });
    expect(
      (
        await api.json<IngestionRun>(
          'POST',
          `/knowledge/documents/${first.body.document.id}/reindex`,
        )
      ).status,
    ).toBe(200);
    await idle();
    detail = await api.json<DocumentDetail>(
      'GET',
      `/knowledge/documents/${first.body.document.id}`,
    );
    expect(detail.body.versions[0]!.embeddedChunkCount).toBe(1);

    expect((await upload({ sourceId: policySource.id }, 'admin-policy.md', doc)).body.status).toBe(
      'unchanged',
    );
    const second = await upload(
      { sourceId: policySource.id },
      'admin-policy.md',
      `${doc}\n\nEmergency access accounts are reviewed quarterly.`,
    );
    expect(second.body.status).toBe('created');
    await idle();
    detail = await api.json<DocumentDetail>(
      'GET',
      `/knowledge/documents/${first.body.document.id}`,
    );
    expect(detail.body.versions.map((v) => [v.versionNumber, v.status])).toEqual([
      [2, 'indexed'],
      [1, 'superseded'],
    ]);
    const original = await fetch(
      `${t.baseUrl}/knowledge/documents/${first.body.document.id}/versions/${detail.body.versions[1]!.id}/original`,
    );
    expect(original.headers.get('content-disposition')).toContain('attachment');
    expect(await original.text()).toBe(doc);

    const search = await api.json<KnowledgeSearchResult>('POST', '/knowledge/search', {
      query: 'phishing-resistant MFA for administrators',
    });
    expect(search.body.semanticSearch).toBe(true);
    expect(search.body.hits[0]).toMatchObject({
      documentTitle: 'admin-policy',
      category: 'organisation-policy',
    });
  });

  it('imports framework versions with licence enforcement and serves controls', async () => {
    const nist = await api.json<ComplianceFramework>('POST', '/compliance/frameworks', {
      key: 'nist-800-53',
      name: 'NIST SP 800-53',
      publisher: 'NIST',
      family: 'nist',
      licenceType: 'public',
      officialSourceUrl: 'https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final',
    });
    expect(nist.status).toBe(201);
    const imported = await importVersion(
      nist.body.id,
      { version: '5.2.0', format: 'oscal-catalog', publicationDate: '2025-08-27' },
      'catalog.json',
      JSON.stringify(OSCAL),
    );
    expect(imported.status).toBe(201);
    expect(imported.body).toMatchObject({
      controlCount: 2,
      version: { version: '5.2.0', lifecycleStatus: 'current' },
    });
    await idle();
    const controls = await api.json<Paged<ComplianceControl>>(
      'GET',
      '/compliance/controls?frameworkKey=nist-800-53&search=inactive',
    );
    expect(controls.body.items.map((c) => c.controlId)).toEqual(['AC-2']);
    const versions = await api.json<{ indexStatus: string; controlCount: number }[]>(
      'GET',
      '/compliance/versions',
    );
    expect(versions.body[0]).toMatchObject({ indexStatus: 'indexed', controlCount: 2 });

    const cis = await api.json<ComplianceFramework>('POST', '/compliance/frameworks', {
      key: 'cis-m365',
      name: 'CIS Microsoft 365 Foundations Benchmark',
      publisher: 'CIS',
      family: 'cis',
      licenceType: 'restricted',
    });
    const csv = 'control_id,title\n1.1.1,Ensure administrative accounts are cloud-only\n';
    // Regression: the multipart string "false" must never count as a licence confirmation.
    expect(
      (
        await importVersion(
          cis.body.id,
          { version: '5.0.0', format: 'controls-csv', licenceConfirmed: 'false' },
          'cis.csv',
          csv,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await importVersion(
          cis.body.id,
          { version: '5.0.0', format: 'controls-csv' },
          'cis.csv',
          csv,
        )
      ).status,
    ).toBe(400);
    const downloadRestricted = await api.json(
      'POST',
      `/compliance/frameworks/${cis.body.id}/versions`,
      {
        version: '5.0.0',
        format: 'controls-csv',
        sourceUrl: 'https://example.com/cis.csv',
        licenceConfirmed: true,
      },
    );
    expect(downloadRestricted.status).toBe(400);
    expect(
      (
        await importVersion(
          cis.body.id,
          { version: '5.0.0', format: 'controls-csv', licenceConfirmed: 'true' },
          'cis.csv',
          csv,
        )
      ).status,
    ).toBe(201);

    // Cross-framework mappings keep their origin.
    const ac2 = controls.body.items[0]!;
    const cisControl = (
      await api.json<Paged<ComplianceControl>>('GET', '/compliance/controls?frameworkKey=cis-m365')
    ).body.items[0]!;
    const noRef = await api.json('POST', '/compliance/mappings', {
      fromControlId: cisControl.id,
      toControlId: ac2.id,
      relationship: 'related',
      origin: 'official',
    });
    expect(noRef.status).toBe(400);
    const mapping = await api.json<ControlMapping>('POST', '/compliance/mappings', {
      fromControlId: cisControl.id,
      toControlId: ac2.id,
      relationship: 'related',
      origin: 'organisation',
      rationale: 'Our baseline treats both as account hygiene',
    });
    expect(mapping.status).toBe(201);
    expect(mapping.body).toMatchObject({
      origin: 'organisation',
      status: 'approved',
      from: { controlId: '1.1.1' },
      to: { controlId: 'AC-2', frameworkName: 'NIST SP 800-53' },
    });
    const listed = await api.json<Paged<ControlMapping>>(
      'GET',
      `/compliance/mappings?controlId=${ac2.id}`,
    );
    expect(listed.body.total).toBe(1);
  });

  it('grounds compliance-relevant answers in imported framework controls and organisation policies', async () => {
    const conv = await api.json<Conversation>('POST', '/conversations', {
      profileKey: 'security-advisor',
    });
    const res = await api.stream(`/conversations/${conv.body.id}/messages`, {
      content: 'How should emergency and inactive admin accounts be handled?',
    });
    expect(res.status).toBe(200);
    const labels = eventsOfType(res.events, 'activity').map(
      (e) => `${e.activity.status}:${e.activity.label}`,
    );
    expect(labels).toContain('completed:Checking NIST');
    expect(labels).toContain('skipped:Checking BIO2');
    expect(labels).toContain('completed:Checking Organisation-specific policies');

    const message = eventsOfType(res.events, 'completed')[0]!.message;
    const nist = message.citations.find((c) => c.sourceKind === 'compliance-nist')!;
    expect(nist).toMatchObject({
      controlId: 'AC-2',
      frameworkVersion: '5.2.0',
      publisher: 'NIST',
      url: 'https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final',
      publishedAt: '2025-08-27T00:00:00.000Z',
      cited: true,
    });
    const policy = message.citations.find((c) => c.sourceKind === 'organisation-policies')!;
    expect(policy).toMatchObject({ publisher: 'Security policies', cited: true });
    expect(policy.url).toMatch(/^\/knowledge\/documents\//);

    const v = message.verification!;
    expect(v.sources.find((s) => s.source === 'compliance-nist')!.status).toBe('verified');
    expect(v.sources.find((s) => s.source === 'organisation-policies')!.status).toBe('verified');
    expect(v.sources.find((s) => s.source === 'compliance-bio2')!.status).toBe(
      'source_unavailable',
    );
    expect(v.sources.find((s) => s.source === 'compliance-cis')!.status).toMatch(
      /verified|insufficient_evidence/,
    );
    // AC-2 is backed by retrieved evidence; the invented BIO identifier is flagged.
    expect(v.citationValidation.unverifiedControlIdentifiers).toEqual(['BIO 9.9.9']);
  });

  it('does not send internal content to a provider without document-content approval', async () => {
    await api.json('PATCH', `/admin/ai-providers/${provider.id}`, {
      allowAttachmentContent: false,
    });
    try {
      const conv = await api.json<Conversation>('POST', '/conversations', {
        profileKey: 'security-advisor',
      });
      const before = ai.requests.length;
      const res = await api.stream(`/conversations/${conv.body.id}/messages`, {
        content: 'What is our admin MFA policy for inactive accounts?',
      });
      const message = eventsOfType(res.events, 'completed')[0]!.message;
      const org = message.verification!.sources.find((s) => s.source === 'organisation-policies')!;
      expect(org.status).toBe('source_unavailable');
      expect(org.detail).toContain('not approved');
      expect(message.citations.some((c) => c.sourceKind === 'organisation-policies')).toBe(false);
      expect(JSON.stringify(ai.requests.slice(before))).not.toContain('phishing-resistant');
      // Public framework content is still used.
      expect(message.citations.some((c) => c.sourceKind === 'compliance-nist')).toBe(true);
    } finally {
      await api.json('PATCH', `/admin/ai-providers/${provider.id}`, {
        allowAttachmentContent: true,
      });
    }
  });

  it('synchronises approved website sources and respects robots.txt', async () => {
    const outside = await api.json('POST', '/knowledge/sources', {
      name: 'Bad',
      type: 'website',
      websiteUrls: ['http://10.1.2.3/x'],
    });
    expect(outside.status).toBe(400);
    const site = await api.json<KnowledgeSource>('POST', '/knowledge/sources', {
      name: 'Internal wiki',
      type: 'website',
      category: 'internal-knowledge',
      classification: 'internal',
      websiteUrls: [`${webBase}/guide`, `${webBase}/private/secret`],
    });
    expect(site.status).toBe(201);
    const sync = await api.json<SyncResult>('POST', `/knowledge/sources/${site.body.id}/sync`);
    expect(sync.body).toEqual({ pages: 2, changed: 1, unchanged: 0, failed: 1 });
    await idle();
    const runs = await api.json<Paged<IngestionRun>>(
      'GET',
      `/knowledge/ingestion-runs?sourceId=${site.body.id}`,
    );
    expect(runs.body.items.map((r) => r.status).sort()).toEqual(['skipped', 'succeeded']);
    const again = await api.json<SyncResult>('POST', `/knowledge/sources/${site.body.id}/sync`);
    expect(again.body).toMatchObject({ changed: 0, unchanged: 1 });
    const search = await api.json<KnowledgeSearchResult>('POST', '/knowledge/search', {
      query: 'group naming prefix',
      categories: ['internal-knowledge'],
    });
    expect(search.body.hits[0]?.documentTitle).toBe('Tenant guide');
  });

  it('enforces knowledge and compliance permissions', async () => {
    const reader = await startTestApp({
      AUTH_MODE: 'development',
      DEV_AUTH_ROLES: 'Reader',
      STORAGE_DIR: storageDir,
    });
    try {
      const r = apiClient(reader.baseUrl);
      expect((await r.json('GET', '/knowledge/documents')).status).toBe(200);
      expect((await r.json('GET', '/compliance/frameworks')).status).toBe(200);
      expect(
        (await r.json('POST', '/knowledge/sources', { name: 'x', type: 'upload' })).status,
      ).toBe(403);
      expect(
        (
          await r.json('POST', '/compliance/frameworks', {
            key: 'x1',
            name: 'x',
            publisher: 'x',
            family: 'other',
            licenceType: 'public',
          })
        ).status,
      ).toBe(403);
    } finally {
      await reader.close();
    }
  });

  it('stores document originals in S3-compatible storage when configured', async () => {
    const s3 = await startFakeS3Server();
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKIATESTEXAMPLE');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test-secret-key');
    const app = await startTestApp({
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'atlas365-documents',
      S3_REGION: 'eu-de',
      S3_ENDPOINT: s3.url,
      S3_FORCE_PATH_STYLE: 'true',
      S3_KEY_PREFIX: 'atlas365',
    });
    try {
      const a = apiClient(app.baseUrl);
      const source = await a.json<KnowledgeSource>('POST', '/knowledge/sources', {
        name: 'Runbooks',
        type: 'upload',
        category: 'internal-knowledge',
        classification: 'internal',
      });
      const content =
        '# Runbook\n\n## Break glass\n\nTwo emergency accounts are excluded from Conditional Access.';
      const form = new FormData();
      form.append('sourceId', source.body.id);
      form.append('file', new Blob([content]), 'runbook.md');
      const uploaded = (await (
        await fetch(`${app.baseUrl}/knowledge/documents`, { method: 'POST', body: form })
      ).json()) as UploadDocumentResult;
      await app.app.get(KnowledgeRuntime).idle();

      const keys = [...s3.objects.keys()];
      expect(keys).toEqual([
        expect.stringMatching(
          /^\/atlas365-documents\/atlas365\/documents\/[0-9a-f-]+\/v1-[0-9a-f]{16}\.md$/,
        ),
      ]);
      const detail = await a.json<DocumentDetail>(
        'GET',
        `/knowledge/documents/${uploaded.document.id}`,
      );
      // Ingestion read the original back from object storage.
      expect(detail.body.versions[0]).toMatchObject({ status: 'indexed', chunkCount: 1 });
      const original = await fetch(
        `${app.baseUrl}/knowledge/documents/${uploaded.document.id}/versions/${detail.body.versions[0]!.id}/original`,
      );
      expect(await original.text()).toBe(content);

      // A missing object is reported as not found, not as a server error.
      s3.objects.clear();
      const missing = await fetch(
        `${app.baseUrl}/knowledge/documents/${uploaded.document.id}/versions/${detail.body.versions[0]!.id}/original`,
      );
      expect(missing.status).toBe(404);

      expect((await a.json('DELETE', `/knowledge/documents/${uploaded.document.id}`)).status).toBe(
        204,
      );
      expect(s3.requests.at(-1)).toMatchObject({ method: 'DELETE', path: keys[0] });
    } finally {
      await app.close();
      await s3.close();
      vi.unstubAllEnvs();
    }
  });
});
