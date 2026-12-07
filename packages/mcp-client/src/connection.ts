import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  createGuardedFetch,
  validateOutboundUrl,
  type FetchLike,
  type OutboundPolicy,
} from '@atlas365/security';
import type { McpAuthType, McpToolCapability, McpTransport } from '@atlas365/shared-types';

export const ATLAS_MCP_CLIENT_INFO = { name: 'atlas365', version: '0.1.0' } as const;

export interface McpServerConnectionConfig {
  id: string;
  name: string;
  endpoint: string;
  transport: McpTransport;
  authType: McpAuthType;
  authHeaderName?: string | null | undefined;
  /** Decrypted credential (bearer token or header value). */
  secret?: string | null | undefined;
  timeoutMs: number;
  maxResponseBytes: number;
}

export interface DiscoveredTool {
  name: string;
  title: string | null;
  description: string | null;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown> | null;
  readOnlyHint: boolean | null;
  capability: McpToolCapability | null;
}

export interface ToolCallResult {
  isError: boolean;
  /** Concatenated text content blocks. */
  text: string;
  structuredContent: Record<string, unknown> | null;
  /** Approximate serialised size of the result. */
  bytes: number;
}

export class McpToolNotAllowedError extends Error {
  constructor(server: string, tool: string) {
    super(`Tool "${tool}" on MCP server "${server}" is not on the tool allowlist`);
    this.name = 'McpToolNotAllowedError';
  }
}

export class McpConnectionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'McpConnectionError';
  }
}

interface JsonSchemaLike {
  type?: unknown;
  properties?: Record<string, { type?: unknown }>;
  required?: unknown;
}

function hasStringProperty(schema: JsonSchemaLike, name: string): boolean {
  const prop = schema.properties?.[name];
  if (!prop) return false;
  const t = prop.type;
  return t === 'string' || (Array.isArray(t) && t.includes('string'));
}

/**
 * Infers what a discovered tool can be used for by validating its input schema. The tool name
 * and description are only used to distinguish code-sample search from documentation search;
 * a tool is never assumed to exist or to behave a certain way based on its name alone.
 */
export function inferToolCapability(tool: {
  name: string;
  description?: string | null | undefined;
  inputSchema: Record<string, unknown>;
}): McpToolCapability | null {
  const schema = tool.inputSchema as JsonSchemaLike;
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  const otherRequired = (names: string[]) => required.filter((r) => !names.includes(r));

  if (hasStringProperty(schema, 'url') && otherRequired(['url']).length === 0) return 'fetch';
  if (hasStringProperty(schema, 'query') && otherRequired(['query']).length === 0) {
    const text = `${tool.name} ${tool.description ?? ''}`.toLowerCase();
    if (/code[ _-]?(sample|snippet|example)/.test(text)) return 'code-search';
    return 'search';
  }
  return null;
}

function buildHeaders(config: McpServerConnectionConfig): Record<string, string> {
  if (config.authType === 'none' || !config.secret) return {};
  if (config.authType === 'bearer') return { Authorization: `Bearer ${config.secret}` };
  if (config.authType === 'header' && config.authHeaderName)
    return { [config.authHeaderName]: config.secret };
  return {};
}

/**
 * A connection to one MCP server. Always created by the backend; endpoints are validated
 * against the outbound policy and every HTTP request goes through the SSRF-guarded fetch.
 */
export class McpConnection {
  private client: Client | null = null;
  private readonly fetchImpl: FetchLike;

  constructor(
    readonly config: McpServerConnectionConfig,
    policy: OutboundPolicy,
    fetchOverride?: FetchLike,
  ) {
    validateOutboundUrl(config.endpoint, policy);
    this.fetchImpl =
      fetchOverride ??
      createGuardedFetch({
        ...policy,
        timeoutMs: config.timeoutMs,
        maxResponseBytes: config.maxResponseBytes,
      });
  }

  get connected(): boolean {
    return this.client !== null;
  }

  async connect(signal?: AbortSignal): Promise<void> {
    if (this.client) return;
    const url = new URL(this.config.endpoint);
    const requestInit: RequestInit = { headers: buildHeaders(this.config) };
    const transport: Transport =
      this.config.transport === 'sse'
        ? new SSEClientTransport(url, { requestInit, fetch: this.fetchImpl as never })
        : new StreamableHTTPClientTransport(url, { requestInit, fetch: this.fetchImpl as never });
    const client = new Client(ATLAS_MCP_CLIENT_INFO, { capabilities: {} });
    try {
      await client.connect(transport, { timeout: this.config.timeoutMs, signal });
    } catch (error) {
      await client.close().catch(() => undefined);
      throw new McpConnectionError(
        `Could not connect to MCP server "${this.config.name}": ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    this.client = client;
  }

  serverInfo(): { name: string | null; version: string | null } {
    const v = this.client?.getServerVersion();
    return { name: v?.name ?? null, version: v?.version ?? null };
  }

  async listTools(signal?: AbortSignal): Promise<DiscoveredTool[]> {
    const client = this.requireClient();
    const tools: DiscoveredTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const res = await client.listTools(cursor ? { cursor } : undefined, {
        timeout: this.config.timeoutMs,
        signal,
      });
      for (const t of res.tools) {
        const inputSchema = (t.inputSchema ?? {}) as Record<string, unknown>;
        tools.push({
          name: t.name,
          title: t.title ?? t.annotations?.title ?? null,
          description: t.description ?? null,
          inputSchema,
          outputSchema: (t.outputSchema as Record<string, unknown> | undefined) ?? null,
          readOnlyHint: t.annotations?.readOnlyHint ?? null,
          capability: inferToolCapability({
            name: t.name,
            description: t.description,
            inputSchema,
          }),
        });
      }
      cursor = res.nextCursor;
      if (!cursor) break;
    }
    return tools;
  }

  /**
   * Calls a tool. `allowedTools` is the tool allowlist for this server; calls to tools outside it
   * are rejected before any network request is made.
   */
  async callTool(
    name: string,
    args: Record<string, unknown>,
    allowedTools: ReadonlySet<string>,
    signal?: AbortSignal,
  ): Promise<ToolCallResult> {
    if (!allowedTools.has(name)) throw new McpToolNotAllowedError(this.config.name, name);
    const client = this.requireClient();
    const result = await client.callTool({ name, arguments: args }, undefined, {
      timeout: this.config.timeoutMs,
      maxTotalTimeout: this.config.timeoutMs * 2,
      signal,
    });
    const blocks = Array.isArray(result.content)
      ? (result.content as { type: string; text?: string }[])
      : [];
    const text = blocks
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n');
    const structuredContent =
      result.structuredContent && typeof result.structuredContent === 'object'
        ? (result.structuredContent as Record<string, unknown>)
        : null;
    const bytes =
      Buffer.byteLength(text) +
      (structuredContent ? Buffer.byteLength(JSON.stringify(structuredContent)) : 0);
    if (bytes > this.config.maxResponseBytes) {
      throw new McpConnectionError(
        `Tool result exceeded the maximum size of ${this.config.maxResponseBytes} bytes`,
      );
    }
    return { isError: result.isError === true, text, structuredContent, bytes };
  }

  async close(): Promise<void> {
    const c = this.client;
    this.client = null;
    await c?.close().catch(() => undefined);
  }

  private requireClient(): Client {
    if (!this.client)
      throw new McpConnectionError(`MCP server "${this.config.name}" is not connected`);
    return this.client;
  }
}
