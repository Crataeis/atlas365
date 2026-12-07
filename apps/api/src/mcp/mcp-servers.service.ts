import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Logger } from 'pino';
import {
  and,
  asc,
  eq,
  mcpServers,
  mcpTools,
  notInArray,
  type DatabaseHandle,
} from '@atlas365/database';
import {
  discoverServer,
  McpConnectionPool,
  type McpServerConnectionConfig,
} from '@atlas365/mcp-client';
import {
  OutboundRequestBlockedError,
  validateOutboundUrl,
  type FetchLike,
  type OutboundPolicy,
} from '@atlas365/security';
import type {
  ConnectionTestResult,
  CreateMcpServerInput,
  McpServer,
  McpTool,
  UpdateMcpServerInput,
} from '@atlas365/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { SecretsService } from '../common/secrets.service.js';
import {
  DATABASE,
  LOGGER,
  MCP_FETCH_OVERRIDE,
  MCP_POOL,
  OUTBOUND_POLICY,
} from '../common/tokens.js';
import { toIso } from '../common/zod.js';

type ServerRow = typeof mcpServers.$inferSelect;
type ToolRow = typeof mcpTools.$inferSelect;

const secretContext = (id: string) => `mcp_servers:${id}:secret`;

@Injectable()
export class McpServersService {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    @Inject(OUTBOUND_POLICY) private readonly policy: OutboundPolicy,
    @Inject(MCP_POOL) private readonly pool: McpConnectionPool,
    @Inject(MCP_FETCH_OVERRIDE) private readonly fetchOverride: FetchLike | null,
    @Inject(LOGGER) private readonly logger: Logger,
    private readonly secrets: SecretsService,
    private readonly audit: AuditService,
  ) {}

  private toolDto(t: ToolRow): McpTool {
    return {
      id: t.id,
      serverId: t.serverId,
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.inputSchema,
      readOnlyHint: t.readOnlyHint,
      capability: t.capability as McpTool['capability'],
      allowed: t.allowed,
      discoveredAt: t.discoveredAt.toISOString(),
      lastSeenAt: t.lastSeenAt.toISOString(),
    };
  }

  private toDto(s: ServerRow, tools: ToolRow[]): McpServer {
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      endpoint: s.endpoint,
      transport: s.transport as McpServer['transport'],
      authType: s.authType as McpServer['authType'],
      authHeaderName: s.authHeaderName,
      secretConfigured: !!s.secretEncrypted,
      role: s.role as McpServer['role'],
      enabled: s.enabled,
      timeoutMs: s.timeoutMs,
      maxResponseBytes: s.maxResponseBytes,
      status: s.status as McpServer['status'],
      serverName: s.serverName,
      serverVersion: s.serverVersion,
      lastConnectedAt: toIso(s.lastConnectedAt),
      lastCheckedAt: toIso(s.lastCheckedAt),
      lastError: s.lastError,
      tools: tools.map((t) => this.toolDto(t)),
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  async list(): Promise<McpServer[]> {
    const [servers, tools] = await Promise.all([
      this.database.db.select().from(mcpServers).orderBy(asc(mcpServers.name)),
      this.database.db.select().from(mcpTools).orderBy(asc(mcpTools.name)),
    ]);
    return servers.map((s) =>
      this.toDto(
        s,
        tools.filter((t) => t.serverId === s.id),
      ),
    );
  }

  async getRow(id: string): Promise<ServerRow> {
    const [row] = await this.database.db
      .select()
      .from(mcpServers)
      .where(eq(mcpServers.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('MCP server not found');
    return row;
  }

  async get(id: string): Promise<McpServer> {
    const row = await this.getRow(id);
    const tools = await this.database.db
      .select()
      .from(mcpTools)
      .where(eq(mcpTools.serverId, id))
      .orderBy(asc(mcpTools.name));
    return this.toDto(row, tools);
  }

  async getMicrosoftLearn(): Promise<{ server: ServerRow; tools: ToolRow[] } | null> {
    const [server] = await this.database.db
      .select()
      .from(mcpServers)
      .where(eq(mcpServers.role, 'microsoft-learn'))
      .limit(1);
    if (!server) return null;
    const tools = await this.database.db
      .select()
      .from(mcpTools)
      .where(eq(mcpTools.serverId, server.id));
    return { server, tools };
  }

  connectionConfig(row: ServerRow): McpServerConnectionConfig {
    return {
      id: row.id,
      name: row.name,
      endpoint: row.endpoint,
      transport: row.transport as McpServerConnectionConfig['transport'],
      authType: row.authType as McpServerConnectionConfig['authType'],
      authHeaderName: row.authHeaderName,
      secret: row.secretEncrypted
        ? this.secrets.decrypt(row.secretEncrypted, secretContext(row.id))
        : null,
      timeoutMs: row.timeoutMs,
      maxResponseBytes: row.maxResponseBytes,
    };
  }

  private validateEndpoint(endpoint: string): void {
    try {
      validateOutboundUrl(endpoint, this.policy);
    } catch (error) {
      if (error instanceof OutboundRequestBlockedError)
        throw new BadRequestException(`Endpoint rejected: ${error.message}`);
      throw error;
    }
  }

  private validateAuth(
    authType: string,
    headerName: string | null | undefined,
    hasSecret: boolean,
  ): void {
    if (authType === 'header' && !headerName)
      throw new BadRequestException('authHeaderName is required for header authentication');
    if (authType !== 'none' && !hasSecret)
      throw new BadRequestException('A secret is required for this authentication type');
  }

  async create(input: CreateMcpServerInput): Promise<McpServer> {
    this.validateEndpoint(input.endpoint);
    this.validateAuth(input.authType, input.authHeaderName, !!input.secret);
    const row = await this.database.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(mcpServers)
        .values({
          name: input.name,
          description: input.description,
          endpoint: input.endpoint,
          transport: input.transport,
          authType: input.authType,
          authHeaderName: input.authType === 'header' ? (input.authHeaderName ?? null) : null,
          role: input.role,
          enabled: input.enabled,
          timeoutMs: input.timeoutMs,
          maxResponseBytes: input.maxResponseBytes,
        })
        .returning()
        .catch((e: unknown) => {
          if (String((e as { cause?: { code?: string } }).cause?.code) === '23505') {
            throw new ConflictException(
              'A server with this name already exists, or a Microsoft Learn server is already configured',
            );
          }
          throw e;
        });
      if (input.secret && input.authType !== 'none') {
        const [updated] = await tx
          .update(mcpServers)
          .set({ secretEncrypted: this.secrets.encrypt(input.secret, secretContext(created!.id)) })
          .where(eq(mcpServers.id, created!.id))
          .returning();
        return updated!;
      }
      return created!;
    });
    await this.audit.record({
      action: 'mcp_server.created',
      targetType: 'mcp_server',
      targetId: row.id,
      details: { name: row.name, endpoint: row.endpoint, role: row.role, enabled: row.enabled },
    });
    return this.toDto(row, []);
  }

  async update(id: string, input: UpdateMcpServerInput): Promise<McpServer> {
    const current = await this.getRow(id);
    if (input.endpoint) this.validateEndpoint(input.endpoint);
    const authType = input.authType ?? current.authType;
    const hasSecret =
      input.secret !== undefined ? input.secret !== null : !!current.secretEncrypted;
    this.validateAuth(
      authType,
      input.authHeaderName !== undefined ? input.authHeaderName : current.authHeaderName,
      hasSecret,
    );

    const set: Partial<typeof mcpServers.$inferInsert> = { updatedAt: new Date() };
    for (const key of [
      'name',
      'description',
      'endpoint',
      'transport',
      'authType',
      'authHeaderName',
      'enabled',
      'timeoutMs',
      'maxResponseBytes',
    ] as const) {
      if (input[key] !== undefined) (set as Record<string, unknown>)[key] = input[key];
    }
    if (input.secret !== undefined) {
      set.secretEncrypted =
        input.secret === null ? null : this.secrets.encrypt(input.secret, secretContext(id));
    }
    if (authType === 'none') set.secretEncrypted = null;
    if (input.endpoint !== undefined && input.endpoint !== current.endpoint) {
      set.status = 'unknown';
      set.lastError = null;
    }
    const [row] = await this.database.db
      .update(mcpServers)
      .set(set)
      .where(eq(mcpServers.id, id))
      .returning();
    await this.pool.invalidate(id);
    await this.audit.record({
      action: 'mcp_server.updated',
      targetType: 'mcp_server',
      targetId: id,
      details: {
        changed: Object.keys(input).map((k) => (k === 'secret' ? 'secret (value not logged)' : k)),
      },
    });
    return this.get(row!.id);
  }

  async remove(id: string): Promise<void> {
    const row = await this.getRow(id);
    if (row.role === 'microsoft-learn') {
      throw new BadRequestException(
        'The Microsoft Learn server is the primary documentation source; disable it instead of deleting it',
      );
    }
    await this.database.db.delete(mcpServers).where(eq(mcpServers.id, id));
    await this.pool.invalidate(id);
    await this.audit.record({
      action: 'mcp_server.deleted',
      targetType: 'mcp_server',
      targetId: id,
      details: { name: row.name },
    });
  }

  async setToolAllowed(serverId: string, toolId: string, allowed: boolean): Promise<McpTool> {
    const [row] = await this.database.db
      .update(mcpTools)
      .set({ allowed })
      .where(and(eq(mcpTools.id, toolId), eq(mcpTools.serverId, serverId)))
      .returning();
    if (!row) throw new NotFoundException('Tool not found');
    await this.audit.record({
      action: allowed ? 'mcp_tool.allowed' : 'mcp_tool.blocked',
      targetType: 'mcp_tool',
      targetId: toolId,
      details: { serverId, tool: row.name },
    });
    return this.toolDto(row);
  }

  /**
   * Connects, discovers the server's tools and stores them. New tools are blocked by default,
   * except on the Microsoft Learn server, where tools that declare themselves read-only and whose
   * input schema matches a known capability are allowed automatically.
   */
  async discover(
    id: string,
    options: { audit: boolean } = { audit: true },
  ): Promise<{ result: ConnectionTestResult; server: McpServer }> {
    const row = await this.getRow(id);
    const started = Date.now();
    let result: ConnectionTestResult;
    try {
      const discovery = await discoverServer(
        this.connectionConfig(row),
        this.policy,
        AbortSignal.timeout(row.timeoutMs * 2),
        this.fetchOverride ?? undefined,
      );
      const now = new Date();
      await this.database.db.transaction(async (tx) => {
        const existing = await tx.select().from(mcpTools).where(eq(mcpTools.serverId, id));
        for (const tool of discovery.tools) {
          const prior = existing.find((t) => t.name === tool.name);
          const autoAllow =
            row.role === 'microsoft-learn' &&
            tool.readOnlyHint === true &&
            tool.capability !== null;
          if (prior) {
            await tx
              .update(mcpTools)
              .set({
                title: tool.title,
                description: tool.description,
                inputSchema: tool.inputSchema,
                outputSchema: tool.outputSchema,
                readOnlyHint: tool.readOnlyHint,
                capability: tool.capability,
                lastSeenAt: now,
                // A tool whose schema no longer matches a known capability is blocked again.
                ...(tool.capability === null && prior.allowed && row.role === 'microsoft-learn'
                  ? { allowed: false }
                  : {}),
              })
              .where(eq(mcpTools.id, prior.id));
          } else {
            await tx.insert(mcpTools).values({
              serverId: id,
              name: tool.name,
              title: tool.title,
              description: tool.description,
              inputSchema: tool.inputSchema,
              outputSchema: tool.outputSchema,
              readOnlyHint: tool.readOnlyHint,
              capability: tool.capability,
              allowed: autoAllow,
              discoveredAt: now,
              lastSeenAt: now,
            });
          }
        }
        const names = discovery.tools.map((t) => t.name);
        await tx
          .delete(mcpTools)
          .where(
            names.length
              ? and(eq(mcpTools.serverId, id), notInArray(mcpTools.name, names))
              : eq(mcpTools.serverId, id),
          );
        await tx
          .update(mcpServers)
          .set({
            status: 'connected',
            serverName: discovery.serverName,
            serverVersion: discovery.serverVersion,
            lastConnectedAt: now,
            lastCheckedAt: now,
            lastError: null,
          })
          .where(eq(mcpServers.id, id));
      });
      result = {
        ok: true,
        message: `Connected to ${discovery.serverName ?? row.name}; ${discovery.tools.length} tool(s) discovered`,
        durationMs: discovery.durationMs,
        details: {
          tools: discovery.tools.map((t) => ({ name: t.name, capability: t.capability })),
        },
      };
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      await this.database.db
        .update(mcpServers)
        .set({ status: 'error', lastCheckedAt: new Date(), lastError: message })
        .where(eq(mcpServers.id, id));
      this.logger.warn({ serverId: id, error: message }, 'MCP server discovery failed');
      result = { ok: false, message, durationMs: Date.now() - started };
    }
    await this.pool.invalidate(id);
    if (options.audit) {
      await this.audit.record({
        action: 'mcp_server.tested',
        targetType: 'mcp_server',
        targetId: id,
        outcome: result.ok ? 'success' : 'failure',
        details: { message: result.message },
      });
    }
    return { result, server: await this.get(id) };
  }
}
