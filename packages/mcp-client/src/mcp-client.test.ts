import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFakeMcpServer, type FakeMcpServer } from '../../../tests/support/fake-mcp-server.js';
import { McpConnection, McpToolNotAllowedError, inferToolCapability } from './connection.js';
import { McpConnectionPool, discoverServer } from './pool.js';

describe('inferToolCapability', () => {
  it('infers capabilities from validated input schemas', () => {
    const q = { type: 'object', properties: { query: { type: 'string' } } };
    expect(inferToolCapability({ name: 'microsoft_docs_search', inputSchema: q })).toBe('search');
    expect(
      inferToolCapability({ name: 'x', description: 'Search code samples', inputSchema: q }),
    ).toBe('code-search');
    expect(
      inferToolCapability({
        name: 'fetch',
        inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
      }),
    ).toBe('fetch');
    // Additional required parameters make a tool unusable for the generic capability.
    expect(
      inferToolCapability({
        name: 's',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' }, tenant: { type: 'string' } },
          required: ['query', 'tenant'],
        },
      }),
    ).toBeNull();
    expect(
      inferToolCapability({
        name: 'delete',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
      }),
    ).toBeNull();
  });
});

describe('MCP connection (against an SDK-based test double)', () => {
  let server: FakeMcpServer;
  const policy = { privateHostAllowlist: ['127.0.0.1'] };
  const config = () => ({
    id: 'srv',
    name: 'Fake',
    endpoint: server.url,
    transport: 'streamable-http' as const,
    authType: 'none' as const,
    timeoutMs: 5000,
    maxResponseBytes: 512 * 1024,
  });

  beforeAll(async () => {
    server = await startFakeMcpServer({
      docs: [{ title: 'Doc', url: 'https://learn.microsoft.com/doc', content: 'content' }],
      includeWriteTool: true,
    });
  });
  afterAll(async () => server.close());

  it('discovers tools dynamically', async () => {
    const result = await discoverServer(config(), policy);
    expect(result.serverName).toBe('Fake Microsoft Learn MCP Server');
    const byName = Object.fromEntries(result.tools.map((t) => [t.name, t]));
    expect(byName['microsoft_docs_search']).toMatchObject({
      capability: 'search',
      readOnlyHint: true,
    });
    expect(byName['microsoft_docs_fetch']).toMatchObject({ capability: 'fetch' });
    expect(byName['delete_everything']).toMatchObject({ readOnlyHint: false, capability: null });
  });

  it('enforces the tool allowlist before any request is sent', async () => {
    const conn = new McpConnection(config(), policy);
    await conn.connect();
    const before = server.calls.length;
    await expect(
      conn.callTool('delete_everything', { target: 'x' }, new Set(['microsoft_docs_search'])),
    ).rejects.toBeInstanceOf(McpToolNotAllowedError);
    expect(server.calls.length).toBe(before);
    const ok = await conn.callTool(
      'microsoft_docs_search',
      { query: 'x' },
      new Set(['microsoft_docs_search']),
    );
    expect(ok.structuredContent?.['results']).toHaveLength(1);
    await conn.close();
  });

  it('enforces the response size limit', async () => {
    const conn = new McpConnection({ ...config(), maxResponseBytes: 64 }, policy);
    await expect(conn.connect()).rejects.toThrow();
  });

  it('rejects private endpoints unless allow-listed', () => {
    expect(() => new McpConnection(config(), { privateHostAllowlist: [] })).toThrow(/allow-listed/);
  });

  it('reuses pooled connections and reconnects after invalidation', async () => {
    const pool = new McpConnectionPool(policy);
    const a = await pool.acquire(config());
    const b = await pool.acquire(config());
    expect(a).toBe(b);
    await pool.invalidate('srv');
    const c = await pool.acquire(config());
    expect(c).not.toBe(a);
    // A configuration change creates a new connection.
    const d = await pool.acquire({ ...config(), timeoutMs: 6000 });
    expect(d).not.toBe(c);
    await pool.closeAll();
  });
});
