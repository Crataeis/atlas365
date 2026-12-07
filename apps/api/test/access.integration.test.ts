import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWK } from 'jose';
import type {
  AiProvider,
  Conversation,
  KnowledgeSearchResult,
  KnowledgeSource,
  Paged,
  KnowledgeDocument,
} from '@atlas365/shared-types';
import { startFakeMcpServer, type FakeMcpServer } from '../../../tests/support/fake-mcp-server.js';
import {
  startFakeOpenAiServer,
  type FakeOpenAiServer,
} from '../../../tests/support/fake-openai-server.js';
import { EntraTokenVerifier } from '../src/auth/entra-token-verifier.js';
import { KnowledgeRuntime } from '../src/knowledge/knowledge-runtime.service.js';
import { apiClient, eventsOfType, startTestApp, type ApiClient, type TestApp } from './helpers.js';

const TENANT = '11111111-2222-3333-4444-555555555555';
const AUDIENCE = 'api://atlas365-test';

describe('per-source access control for knowledge content', () => {
  let t: TestApp;
  let ai: FakeOpenAiServer;
  let mcp: FakeMcpServer;
  let admin: ApiClient;
  let security: ApiClient;
  let engineer: ApiClient;
  let documentId: string;

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k', alg: 'RS256' } as JWK;
    const verifier = new EntraTokenVerifier({
      tenantId: TENANT,
      audience: AUDIENCE,
      keyResolver: createLocalJWKSet({ keys: [jwk] }),
    });
    const token = (oid: string, roles: string[]) =>
      new SignJWT({ tid: TENANT, oid, scp: 'access_as_user', name: oid, roles })
        .setProtectedHeader({ alg: 'RS256', kid: 'k' })
        .setIssuer(`https://login.microsoftonline.com/${TENANT}/v2.0`)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(privateKey);
    ai = await startFakeOpenAiServer({
      answer: (req) =>
        req.messages.at(-1)!.content.includes('incident playbook')
          ? 'Follow the incident playbook. [1]'
          : 'No internal content. [1]',
      classify: () => ({
        intent: 'security',
        microsoft_related: true,
        compliance_relevant: true,
        needs_code_samples: false,
        domains: [],
        search_queries: ['incident response'],
        language: 'en',
      }),
    });
    mcp = await startFakeMcpServer({
      docs: [
        {
          title: 'Incident response',
          url: 'https://learn.microsoft.com/x',
          content: '## IR\nIncident response guidance.',
        },
      ],
    });
    t = await startTestApp(
      {
        AUTH_MODE: 'entra',
        ENTRA_TENANT_ID: TENANT,
        ENTRA_API_AUDIENCE: AUDIENCE,
        MS_LEARN_MCP_ENDPOINT: mcp.url,
      },
      { entraVerifier: verifier },
    );
    const as = async (oid: string, roles: string[]) =>
      apiClient(t.baseUrl, { authorization: `Bearer ${await token(oid, roles)}` });
    admin = await as('admin', ['Administrator']);
    security = await as('sec', ['SecuritySpecialist']);
    engineer = await as('eng', ['Engineer']);

    const provider = (
      await admin.json<AiProvider>('POST', '/admin/ai-providers', {
        name: 'Fake',
        type: 'openai-compatible',
        endpoint: ai.baseUrl,
        authType: 'none',
        dataProcessingApproved: true,
        allowAttachmentContent: true,
      })
    ).body;
    await admin.json('POST', '/admin/ai-models', {
      providerId: provider.id,
      displayName: 'Chat',
      deploymentName: 'chat',
      isDefault: true,
    });
    const source = await admin.json<KnowledgeSource>('POST', '/knowledge/sources', {
      name: 'SOC playbooks',
      type: 'upload',
      category: 'organisation-policy',
      classification: 'confidential',
      allowedRoles: ['SecuritySpecialist'],
    });
    expect(source.body.allowedRoles).toEqual(['SecuritySpecialist']);
    const form = new FormData();
    form.append('sourceId', source.body.id);
    form.append(
      'file',
      new Blob([
        '# Playbook\n\n## Incident response\n\nUse the incident playbook and isolate the device.',
      ]),
      'playbook.md',
    );
    const tokenAdmin = await token('admin', ['Administrator']);
    const res = await fetch(`${t.baseUrl}/knowledge/documents`, {
      method: 'POST',
      body: form,
      headers: { authorization: `Bearer ${tokenAdmin}` },
    });
    documentId = ((await res.json()) as { document: { id: string } }).document.id;
    await t.app.get(KnowledgeRuntime).idle();
  });

  afterAll(async () => {
    await t?.close();
    await ai?.close();
    await mcp?.close();
  });

  it('shows restricted sources and documents only to permitted roles', async () => {
    expect(
      (await security.json<KnowledgeSource[]>('GET', '/knowledge/sources')).body.map((s) => s.name),
    ).toContain('SOC playbooks');
    expect(
      (await engineer.json<KnowledgeSource[]>('GET', '/knowledge/sources')).body.map((s) => s.name),
    ).not.toContain('SOC playbooks');
    expect(
      (await security.json<Paged<KnowledgeDocument>>('GET', '/knowledge/documents')).body.total,
    ).toBe(1);
    expect(
      (await engineer.json<Paged<KnowledgeDocument>>('GET', '/knowledge/documents')).body.total,
    ).toBe(0);
    expect((await engineer.json('GET', `/knowledge/documents/${documentId}`)).status).toBe(404);
    expect((await engineer.json('GET', `/knowledge/documents/${documentId}/chunks`)).status).toBe(
      404,
    );
    expect((await security.json('GET', `/knowledge/documents/${documentId}`)).status).toBe(200);
  });

  it('applies source access control to search and to chat retrieval', async () => {
    expect(
      (
        await security.json<KnowledgeSearchResult>('POST', '/knowledge/search', {
          query: 'incident playbook',
        })
      ).body.hits,
    ).toHaveLength(1);
    expect(
      (
        await engineer.json<KnowledgeSearchResult>('POST', '/knowledge/search', {
          query: 'incident playbook',
        })
      ).body.hits,
    ).toHaveLength(0);

    const ask = async (client: ApiClient) => {
      const conv = await client.json<Conversation>('POST', '/conversations', {
        profileKey: 'security-advisor',
      });
      const res = await client.stream(`/conversations/${conv.body.id}/messages`, {
        content: 'What is our incident response playbook?',
      });
      return eventsOfType(res.events, 'completed')[0]!.message;
    };
    const allowed = await ask(security);
    expect(allowed.citations.some((c) => c.sourceKind === 'organisation-policies')).toBe(true);
    const denied = await ask(engineer);
    expect(denied.citations.some((c) => c.sourceKind === 'organisation-policies')).toBe(false);
    expect(
      denied.verification!.sources.find((s) => s.source === 'organisation-policies')!.status,
    ).toBe('source_unavailable');
  });
});
