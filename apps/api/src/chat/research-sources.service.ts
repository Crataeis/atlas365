import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, knowledgeDomains, toolExecutions, type DatabaseHandle } from '@atlas365/database';
import { McpConnectionPool } from '@atlas365/mcp-client';
import type { DomainDefinition, KnowledgeSource } from '@atlas365/ai-core';
import { MicrosoftLearnConnector, type ToolExecutionSink } from '@atlas365/source-connectors';
import { DATABASE, MCP_POOL } from '../common/tokens.js';
import { KnowledgeRuntime } from '../knowledge/knowledge-runtime.service.js';
import { McpServersService } from '../mcp/mcp-servers.service.js';
import { KnowledgeBaseSource } from './knowledge-base-source.js';

export interface ChatProviderInfo {
  name: string;
  dataProcessingApproved: boolean;
  allowAttachmentContent: boolean;
}

export interface LearnResolution {
  connector: MicrosoftLearnConnector | null;
  unavailableReason: string | null;
}

/**
 * Resolves the knowledge sources available to a research run. Availability is decided here from
 * configuration and stored state — never by the model.
 */
@Injectable()
export class ResearchSourcesService {
  private discoveryAttempted = new Map<string, number>();

  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    @Inject(MCP_POOL) private readonly pool: McpConnectionPool,
    private readonly mcpServers: McpServersService,
    private readonly runtime: KnowledgeRuntime,
  ) {}

  async domains(): Promise<DomainDefinition[]> {
    const rows = await this.database.db
      .select()
      .from(knowledgeDomains)
      .where(eq(knowledgeDomains.enabled, true))
      .orderBy(asc(knowledgeDomains.sortOrder));
    return rows.map((r) => ({ key: r.key, name: r.name, keywords: r.keywords }));
  }

  toolExecutionSink(researchRunId: string | null): ToolExecutionSink {
    return {
      record: async (e) => {
        const [row] = await this.database.db
          .insert(toolExecutions)
          .values({
            researchRunId,
            mcpServerId: e.serverId,
            serverName: e.serverName,
            toolName: e.toolName,
            arguments: e.arguments,
            status: e.status,
            durationMs: e.durationMs,
            resultCount: e.resultCount,
            responseBytes: e.responseBytes,
            error: e.error,
            startedAt: e.startedAt,
          })
          .returning({ id: toolExecutions.id });
        return row?.id ?? null;
      },
    };
  }

  /**
   * Returns the Microsoft Learn connector. If the server's tools have never been discovered, a
   * discovery is attempted first (at most once per 5 minutes) so a fresh installation works
   * without manual steps.
   */
  async microsoftLearn(researchRunId: string | null): Promise<LearnResolution> {
    let learn = await this.mcpServers.getMicrosoftLearn();
    if (!learn)
      return { connector: null, unavailableReason: 'No Microsoft Learn MCP server is configured' };
    if (!learn.server.enabled) {
      return {
        connector: null,
        unavailableReason: 'The Microsoft Learn MCP server is disabled by an administrator',
      };
    }
    if (learn.tools.length === 0) {
      const last = this.discoveryAttempted.get(learn.server.id) ?? 0;
      if (Date.now() - last > 5 * 60_000) {
        this.discoveryAttempted.set(learn.server.id, Date.now());
        await this.mcpServers.discover(learn.server.id, { audit: false });
        learn = await this.mcpServers.getMicrosoftLearn();
      }
      if (!learn || learn.tools.length === 0) {
        const lastError = learn?.server.lastError;
        return {
          connector: null,
          unavailableReason: `Microsoft Learn tools could not be discovered${lastError ? `: ${lastError}` : ''}`,
        };
      }
    }
    const connector = new MicrosoftLearnConnector(
      {
        config: this.mcpServers.connectionConfig(learn.server),
        tools: learn.tools.map((t) => ({
          name: t.name,
          capability: t.capability as 'search' | 'fetch' | 'code-search' | null,
          allowed: t.allowed,
        })),
      },
      this.pool,
      this.toolExecutionSink(researchRunId),
    );
    if (!connector.capabilities().search) {
      return {
        connector: null,
        unavailableReason:
          'No documentation search tool on the Microsoft Learn server is allowed (check the tool allowlist)',
      };
    }
    return { connector, unavailableReason: null };
  }

  /**
   * Compliance framework sources, backed by imported framework versions (BIO2, NIST, CIS). A family
   * without imported content is reported as unavailable so answers disclose that alignment was not
   * verified.
   */
  complianceSources(
    chatProvider: ChatProviderInfo,
    userRoles?: readonly string[],
  ): KnowledgeSource[] {
    const make = (
      kind: 'compliance-bio2' | 'compliance-nist' | 'compliance-cis',
      label: string,
      family: 'bio' | 'nist' | 'cis',
    ) =>
      new KnowledgeBaseSource({
        db: this.database.db,
        resolveEmbedder: this.runtime.resolveEmbedder,
        kind,
        label,
        scope: { frameworkFamily: family },
        chatProvider,
        userRoles,
      });
    return [
      make('compliance-bio2', 'BIO2', 'bio'),
      make('compliance-nist', 'NIST', 'nist'),
      make('compliance-cis', 'CIS Benchmarks', 'cis'),
    ];
  }

  organisationSources(
    chatProvider: ChatProviderInfo,
    userRoles?: readonly string[],
  ): KnowledgeSource[] {
    return [
      new KnowledgeBaseSource({
        db: this.database.db,
        resolveEmbedder: this.runtime.resolveEmbedder,
        kind: 'organisation-policies',
        label: 'Organisation-specific policies',
        scope: { category: 'organisation-policy' },
        chatProvider,
        userRoles,
      }),
    ];
  }

  internalSources(
    chatProvider: ChatProviderInfo,
    userRoles?: readonly string[],
  ): KnowledgeSource[] {
    return [
      new KnowledgeBaseSource({
        db: this.database.db,
        resolveEmbedder: this.runtime.resolveEmbedder,
        kind: 'internal-knowledge',
        label: 'Internal knowledge base',
        scope: { category: 'internal-knowledge' },
        chatProvider,
        userRoles,
      }),
    ];
  }
}
