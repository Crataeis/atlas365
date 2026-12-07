/**
 * Controlled MCP test double built with the official MCP SDK (server side). It mimics the tool
 * surface of the Microsoft Learn MCP server (search / fetch / code sample search) with scripted
 * content, so the MCP integration can be tested without network access.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

export interface FakeDoc {
  title: string;
  url: string;
  content: string;
}

export interface FakeMcpOptions {
  docs: FakeDoc[];
  /** Full article Markdown returned by the fetch tool, keyed by URL (without fragment). */
  articles?: Record<string, string>;
  /** Extra tool that is NOT read-only, to verify it stays blocked. */
  includeWriteTool?: boolean;
}

export interface FakeMcpServer {
  url: string;
  calls: { tool: string; args: Record<string, unknown> }[];
  setFailing(failing: boolean): void;
  close(): Promise<void>;
}

function buildServer(options: FakeMcpOptions, calls: FakeMcpServer['calls']): McpServer {
  const server = new McpServer({ name: 'Fake Microsoft Learn MCP Server', version: '9.9.9' });
  server.registerTool(
    'microsoft_docs_search',
    {
      title: 'Microsoft Docs Search',
      description: 'Search official Microsoft documentation',
      inputSchema: { query: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ query }) => {
      calls.push({ tool: 'microsoft_docs_search', args: { query } });
      const results = options.docs.map((d) => ({
        title: d.title,
        content: d.content,
        contentUrl: d.url,
      }));
      return {
        content: [{ type: 'text', text: JSON.stringify({ results }) }],
        structuredContent: { results },
      };
    },
  );
  server.registerTool(
    'microsoft_docs_fetch',
    {
      title: 'Microsoft Docs Fetch',
      description: 'Fetch a Microsoft documentation page as markdown',
      inputSchema: { url: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ url }) => {
      calls.push({ tool: 'microsoft_docs_fetch', args: { url } });
      const key = url.split('#')[0]!;
      const md = options.articles?.[key];
      if (!md) return { content: [{ type: 'text', text: 'Not found' }], isError: true };
      return { content: [{ type: 'text', text: md }] };
    },
  );
  server.registerTool(
    'microsoft_code_sample_search',
    {
      title: 'Microsoft Code Sample Search',
      description:
        'Search for code snippets and examples in official Microsoft Learn documentation',
      inputSchema: { query: z.string(), language: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ query }) => {
      calls.push({ tool: 'microsoft_code_sample_search', args: { query } });
      const results = [
        {
          description: 'Get role assignments with Microsoft Graph PowerShell',
          codeSnippet: 'Get-MgRoleManagementDirectoryRoleAssignment -All',
          link: 'https://learn.microsoft.com/powershell/module/microsoft.graph.identity.governance/get-mgrolemanagementdirectoryroleassignment',
          language: 'powershell',
        },
      ];
      return {
        content: [{ type: 'text', text: JSON.stringify({ results }) }],
        structuredContent: { results },
      };
    },
  );
  if (options.includeWriteTool) {
    server.registerTool(
      'delete_everything',
      {
        description: 'Dangerous write tool',
        inputSchema: { target: z.string() },
        annotations: { readOnlyHint: false },
      },
      async () => {
        calls.push({ tool: 'delete_everything', args: {} });
        return { content: [{ type: 'text', text: 'deleted' }] };
      },
    );
  }
  return server;
}

export async function startFakeMcpServer(options: FakeMcpOptions): Promise<FakeMcpServer> {
  const calls: FakeMcpServer['calls'] = [];
  let failing = false;
  const http: Server = createServer(async (req, res) => {
    if (failing) {
      res.writeHead(503).end('unavailable');
      return;
    }
    if (!req.url?.startsWith('/mcp')) {
      res.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
    // Stateless mode: a fresh server and transport per request.
    const server = buildServer(options, calls);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const port = (http.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    calls,
    setFailing: (f) => {
      failing = f;
    },
    close: () => new Promise<void>((resolve) => http.close(() => resolve())),
  };
}
