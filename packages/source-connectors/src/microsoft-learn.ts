import {
  type McpConnectionPool,
  McpToolNotAllowedError,
  type McpServerConnectionConfig,
  type ToolCallResult,
} from '@atlas365/mcp-client';
import type { McpToolCapability } from '@atlas365/shared-types';
import {
  detectEvidenceFlags,
  publisherForUrl,
  safeHttpUrl,
  type Evidence,
  type ToolExecutionSink,
} from './evidence.js';

export interface McpToolBinding {
  name: string;
  capability: McpToolCapability | null;
  allowed: boolean;
}

export interface McpSourceServer {
  config: McpServerConnectionConfig;
  tools: McpToolBinding[];
}

export type SearchOutcome =
  | { ok: true; evidence: Evidence[]; toolName: string }
  | { ok: false; error: string; blocked: boolean; toolName: string | null };

export type FetchOutcome =
  | {
      ok: true;
      markdown: string;
      toolName: string;
      toolExecutionId: string | null;
      retrievedAt: Date;
    }
  | { ok: false; error: string; toolName: string | null };

const MAX_CHUNK_CHARS = 4000;

function firstSectionHeading(content: string): string | null {
  const m = /^#{2,3}\s+(.+)$/m.exec(content);
  return m?.[1]?.trim() ?? null;
}

function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function resultsArray(result: ToolCallResult): unknown[] {
  const fromStructured = result.structuredContent?.['results'];
  if (Array.isArray(fromStructured)) return fromStructured;
  const parsed = parseJsonText(result.text) as { results?: unknown } | unknown[] | null;
  if (Array.isArray(parsed)) return parsed;
  if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as { results?: unknown }).results)
  ) {
    return (parsed as { results: unknown[] }).results;
  }
  return [];
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}

/** Documentation source used by the research orchestrator (implemented by MicrosoftLearnConnector). */
export interface DocumentationSource {
  readonly sourceKind: 'microsoft-learn';
  readonly serverName: string;
  capabilities(): Record<McpToolCapability, string | null>;
  search(query: string, signal?: AbortSignal): Promise<SearchOutcome>;
  searchCode(
    query: string,
    language: string | undefined,
    signal?: AbortSignal,
  ): Promise<SearchOutcome>;
  fetchArticle(url: string, signal?: AbortSignal): Promise<FetchOutcome>;
}

/**
 * Microsoft Learn source connector. Talks to the Microsoft Learn MCP server through the generic
 * MCP client. Tools are selected by validated capability (see inferToolCapability) and must be
 * on the server's tool allowlist; no tool name is hard-coded.
 */
export class MicrosoftLearnConnector implements DocumentationSource {
  readonly sourceKind = 'microsoft-learn' as const;

  constructor(
    private readonly server: McpSourceServer,
    private readonly pool: McpConnectionPool,
    private readonly sink: ToolExecutionSink,
  ) {}

  get serverName(): string {
    return this.server.config.name;
  }

  private toolFor(capability: McpToolCapability): McpToolBinding | undefined {
    return this.server.tools.find((t) => t.capability === capability && t.allowed);
  }

  capabilities(): Record<McpToolCapability, string | null> {
    return {
      search: this.toolFor('search')?.name ?? null,
      fetch: this.toolFor('fetch')?.name ?? null,
      'code-search': this.toolFor('code-search')?.name ?? null,
    };
  }

  private allowedSet(): Set<string> {
    return new Set(this.server.tools.filter((t) => t.allowed).map((t) => t.name));
  }

  /** Executes a tool call with one reconnect attempt and records the execution. */
  private async execute(
    toolName: string,
    args: Record<string, unknown>,
    signal: AbortSignal | undefined,
    countResults: (r: ToolCallResult) => number,
  ): Promise<
    | { ok: true; result: ToolCallResult; executionId: string | null; startedAt: Date }
    | { ok: false; error: string; blocked: boolean }
  > {
    const startedAt = new Date();
    const t0 = performance.now();
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const connection = await this.pool.acquire(this.server.config, signal);
        const result = await connection.callTool(toolName, args, this.allowedSet(), signal);
        if (result.isError) {
          throw new Error(`Tool returned an error: ${result.text.slice(0, 300)}`);
        }
        const executionId = await this.sink.record({
          serverId: this.server.config.id,
          serverName: this.server.config.name,
          toolName,
          arguments: args,
          status: 'succeeded',
          durationMs: Math.round(performance.now() - t0),
          resultCount: countResults(result),
          responseBytes: result.bytes,
          error: null,
          startedAt,
        });
        return { ok: true, result, executionId, startedAt };
      } catch (error) {
        lastError = error;
        if (error instanceof McpToolNotAllowedError || signal?.aborted) break;
        await this.pool.invalidate(this.server.config.id);
      }
    }
    const blocked = lastError instanceof McpToolNotAllowedError;
    const message = signal?.aborted
      ? 'Request cancelled'
      : lastError instanceof Error
        ? lastError.message
        : String(lastError);
    await this.sink.record({
      serverId: this.server.config.id,
      serverName: this.server.config.name,
      toolName,
      arguments: args,
      status: blocked ? 'blocked' : 'failed',
      durationMs: Math.round(performance.now() - t0),
      resultCount: null,
      responseBytes: null,
      error: message.slice(0, 1000),
      startedAt,
    });
    return { ok: false, error: message, blocked };
  }

  async search(query: string, signal?: AbortSignal): Promise<SearchOutcome> {
    const tool = this.toolFor('search');
    if (!tool) {
      return {
        ok: false,
        error: 'No allowed documentation search tool is available on this server',
        blocked: true,
        toolName: null,
      };
    }
    const res = await this.execute(tool.name, { query }, signal, (r) => resultsArray(r).length);
    if (!res.ok) return { ...res, toolName: tool.name };
    const evidence: Evidence[] = [];
    resultsArray(res.result).forEach((raw, rank) => {
      if (!raw || typeof raw !== 'object') return;
      const item = raw as Record<string, unknown>;
      const url = safeHttpUrl(item['contentUrl'] ?? item['url'] ?? item['link']);
      const title = str(item['title']);
      const content = str(item['content']) ?? '';
      if (!url || !title) return;
      evidence.push({
        sourceKind: 'microsoft-learn',
        evidenceKind: 'documentation',
        title,
        publisher: publisherForUrl(url),
        url,
        section: firstSectionHeading(content),
        pageNumber: null,
        controlId: null,
        frameworkVersion: null,
        publishedAt: null,
        modifiedAt: null,
        retrievedAt: res.startedAt,
        content: content.slice(0, MAX_CHUNK_CHARS),
        toolName: tool.name,
        serverName: this.server.config.name,
        toolExecutionId: res.executionId,
        flags: detectEvidenceFlags(title, content),
        rank,
        query,
      });
    });
    return { ok: true, evidence, toolName: tool.name };
  }

  async searchCode(
    query: string,
    language: string | undefined,
    signal?: AbortSignal,
  ): Promise<SearchOutcome> {
    const tool = this.toolFor('code-search');
    if (!tool) {
      return {
        ok: false,
        error: 'No allowed code sample search tool is available on this server',
        blocked: true,
        toolName: null,
      };
    }
    const args: Record<string, unknown> = { query };
    if (language) args['language'] = language;
    const res = await this.execute(tool.name, args, signal, (r) => resultsArray(r).length);
    if (!res.ok) return { ...res, toolName: tool.name };
    const evidence: Evidence[] = [];
    resultsArray(res.result).forEach((raw, rank) => {
      if (!raw || typeof raw !== 'object') return;
      const item = raw as Record<string, unknown>;
      const url = safeHttpUrl(item['link'] ?? item['url'] ?? item['contentUrl']);
      const description = str(item['description']) ?? '';
      const code = str(item['codeSnippet']) ?? '';
      const lang = str(item['language']) ?? '';
      if (!url || !code) return;
      const title = description.split('\n')[0]?.slice(0, 160) || 'Code sample';
      evidence.push({
        sourceKind: 'microsoft-learn',
        evidenceKind: 'code-sample',
        title,
        publisher: publisherForUrl(url),
        url,
        section: lang ? `Code sample (${lang})` : 'Code sample',
        pageNumber: null,
        controlId: null,
        frameworkVersion: null,
        publishedAt: null,
        modifiedAt: null,
        retrievedAt: res.startedAt,
        content: `${description}\n\n\`\`\`${lang}\n${code}\n\`\`\``.slice(0, MAX_CHUNK_CHARS),
        toolName: tool.name,
        serverName: this.server.config.name,
        toolExecutionId: res.executionId,
        flags: detectEvidenceFlags(title, description),
        rank,
        query,
      });
    });
    return { ok: true, evidence, toolName: tool.name };
  }

  /** Fetches a complete article as Markdown. Only call with URLs obtained from search results. */
  async fetchArticle(url: string, signal?: AbortSignal): Promise<FetchOutcome> {
    const tool = this.toolFor('fetch');
    if (!tool)
      return {
        ok: false,
        error: 'No allowed document fetch tool is available on this server',
        toolName: null,
      };
    const safe = safeHttpUrl(url);
    if (!safe) return { ok: false, error: 'Invalid URL', toolName: tool.name };
    const res = await this.execute(tool.name, { url: safe }, signal, (r) => (r.text ? 1 : 0));
    if (!res.ok) return { ok: false, error: res.error, toolName: tool.name };
    if (!res.result.text.trim())
      return { ok: false, error: 'The document was empty', toolName: tool.name };
    return {
      ok: true,
      markdown: res.result.text,
      toolName: tool.name,
      toolExecutionId: res.executionId,
      retrievedAt: res.startedAt,
    };
  }
}
