import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWK } from 'jose';
import { auditLogs, eq } from '@atlas365/database';
import type { Conversation, CurrentUser } from '@atlas365/shared-types';
import { EntraTokenVerifier } from '../src/auth/entra-token-verifier.js';
import { apiClient, startTestApp, type TestApp } from './helpers.js';

const TENANT = '11111111-2222-3333-4444-555555555555';
const OTHER_TENANT = '99999999-2222-3333-4444-555555555555';
const AUDIENCE = 'api://atlas365-test';

describe('Microsoft Entra ID authentication and RBAC', () => {
  let t: TestApp;
  let sign: (
    claims: Record<string, unknown>,
    opts?: { iss?: string; aud?: string; exp?: string },
  ) => Promise<string>;

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = {
      ...(await exportJWK(publicKey)),
      kid: 'test-key',
      alg: 'RS256',
      use: 'sig',
    } as JWK;
    const verifier = new EntraTokenVerifier({
      tenantId: TENANT,
      audience: AUDIENCE,
      requiredScope: `${AUDIENCE}/access_as_user`,
      keyResolver: createLocalJWKSet({ keys: [jwk] }),
    });
    sign = (claims, opts = {}) =>
      new SignJWT({ tid: TENANT, scp: 'access_as_user', name: 'Test User', ...claims })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuer(opts.iss ?? `https://login.microsoftonline.com/${TENANT}/v2.0`)
        .setAudience(opts.aud ?? AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(opts.exp ?? '10m')
        .sign(privateKey);
    t = await startTestApp(
      {
        AUTH_MODE: 'entra',
        ENTRA_TENANT_ID: TENANT,
        ENTRA_API_AUDIENCE: AUDIENCE,
        ENTRA_API_SCOPE: `${AUDIENCE}/access_as_user`,
      },
      { entraVerifier: verifier },
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  const as = (token?: string) =>
    apiClient(t.baseUrl, token ? { authorization: `Bearer ${token}` } : {});

  it('exposes only public endpoints without a token', async () => {
    expect((await as().json('GET', '/health/live')).status).toBe(200);
    const config = await as().json<{ mode: string; tenantId: string }>('GET', '/auth/config');
    expect(config.body).toMatchObject({ mode: 'entra', tenantId: TENANT });
    expect((await as().json('GET', '/me')).status).toBe(401);
    expect((await as().json('GET', '/conversations')).status).toBe(401);
  });

  it('accepts a valid user token and maps app roles to permissions', async () => {
    const token = await sign({
      oid: 'user-a',
      roles: ['Engineer'],
      preferred_username: 'a@contoso.test',
    });
    const me = await as(token).json<CurrentUser>('GET', '/me');
    expect(me.status).toBe(200);
    expect(me.body.roles).toEqual(['Engineer']);
    expect(me.body.permissions).toContain('assistant:use');
    expect(me.body.permissions).not.toContain('settings:manage');
  });

  it('rejects invalid tokens', async () => {
    const cases = [
      await sign({ oid: 'x', roles: ['Engineer'] }, { aud: 'api://someone-else' }),
      await sign(
        { oid: 'x', roles: ['Engineer'] },
        { iss: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0` },
      ),
      await sign({ oid: 'x', roles: ['Engineer'], tid: OTHER_TENANT }),
      await sign({ oid: 'x', roles: ['Engineer'] }, { exp: '-5m' }),
      await sign({ oid: 'x', roles: ['Engineer'], scp: undefined, idtyp: 'app' }),
      await sign({ oid: 'x', roles: ['Engineer'], scp: 'User.Read' }),
      'not-a-jwt',
    ];
    for (const token of cases) {
      expect((await as(token).json('GET', '/me')).status).toBe(401);
    }
  });

  it('forbids users without an Atlas365 role', async () => {
    const token = await sign({ oid: 'no-role-user', roles: ['SomethingElse'] });
    expect((await as(token).json('GET', '/me')).status).toBe(403);
  });

  it('enforces permissions server-side and audits denials', async () => {
    const engineer = await sign({ oid: 'user-eng', roles: ['Engineer'] });
    for (const path of [
      '/admin/ai-providers',
      '/admin/mcp-servers',
      '/admin/assistant-profiles',
      '/admin/settings',
      '/admin/audit-logs',
    ]) {
      expect((await as(engineer).json('GET', path)).status).toBe(403);
    }
    expect(
      (
        await as(engineer).json('POST', '/admin/mcp-servers', {
          name: 'x',
          endpoint: 'https://example.com/mcp',
        })
      ).status,
    ).toBe(403);
    const denials = await t.database.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'authorization.denied'));
    expect(denials.length).toBeGreaterThanOrEqual(6);

    const admin = await sign({ oid: 'user-admin', roles: ['Administrator'] });
    expect((await as(admin).json('GET', '/admin/ai-providers')).status).toBe(200);
    const audit = await as(admin).json<{ items: { action: string }[] }>(
      'GET',
      '/admin/audit-logs?action=authorization.denied',
    );
    expect(audit.status).toBe(200);
    expect(audit.body.items.length).toBeGreaterThan(0);

    const knowledgeAdmin = await sign({ oid: 'user-ka', roles: ['KnowledgeAdministrator'] });
    expect((await as(knowledgeAdmin).json('GET', '/admin/settings')).status).toBe(200);
    expect(
      (await as(knowledgeAdmin).json('PATCH', '/admin/settings', { conversationRetentionDays: 30 }))
        .status,
    ).toBe(403);
  });

  it('isolates conversations between users', async () => {
    const a = as(await sign({ oid: 'iso-a', roles: ['Reader'] }));
    const b = as(await sign({ oid: 'iso-b', roles: ['Reader'] }));
    const created = await a.json<Conversation>('POST', '/conversations', {
      title: 'Private notes',
    });
    expect(created.status).toBe(201);
    expect((await b.json('GET', `/conversations/${created.body.id}`)).status).toBe(404);
    expect(
      (await b.json('PATCH', `/conversations/${created.body.id}`, { title: 'hijack' })).status,
    ).toBe(404);
    expect((await b.json('DELETE', `/conversations/${created.body.id}`)).status).toBe(404);
    const listB = await b.json<{ items: Conversation[] }>('GET', '/conversations');
    expect(listB.body.items.find((c) => c.id === created.body.id)).toBeUndefined();
    expect((await a.json('GET', `/conversations/${created.body.id}`)).status).toBe(200);
    expect((await a.json('DELETE', `/conversations/${created.body.id}`)).status).toBe(204);
    expect((await a.json('GET', `/conversations/${created.body.id}`)).status).toBe(404);
  });

  it('validates request bodies', async () => {
    const a = as(await sign({ oid: 'val-a', roles: ['Engineer'] }));
    const res = await a.json<{ message: string[] }>('POST', '/conversations', {
      title: '',
      profileKey: 'x'.repeat(200),
    });
    expect(res.status).toBe(400);
    expect((await a.json('GET', '/conversations/not-a-uuid')).status).toBe(400);
  });
});

describe('development authentication', () => {
  it('uses the configured development roles', async () => {
    const t = await startTestApp({ AUTH_MODE: 'development', DEV_AUTH_ROLES: 'Reader' });
    try {
      const api = apiClient(t.baseUrl);
      const me = await api.json<CurrentUser>('GET', '/me');
      expect(me.body).toMatchObject({ roles: ['Reader'], authMode: 'development' });
      expect((await api.json('GET', '/admin/ai-providers')).status).toBe(403);
    } finally {
      await t.close();
    }
  });
});
