import { createHash } from 'node:crypto';
import type { FetchLike, OutboundPolicy } from '@atlas365/security';
import { McpConnection, type McpServerConnectionConfig } from './connection.js';

interface PoolEntry {
  key: string;
  connection: McpConnection;
  lastUsed: number;
  connecting: Promise<McpConnection> | null;
}

/**
 * Keeps MCP connections open between research runs to avoid the initialisation round trip on
 * every question. Connections are keyed by server id and a hash of their configuration, so any
 * configuration change (endpoint, credential, limits) results in a fresh connection.
 */
export class McpConnectionPool {
  private readonly entries = new Map<string, PoolEntry>();
  private readonly sweeper: NodeJS.Timeout;

  constructor(
    private readonly policy: OutboundPolicy,
    private readonly idleMs = 5 * 60_000,
    private readonly fetchOverride?: FetchLike,
  ) {
    this.sweeper = setInterval(() => void this.sweep(), Math.min(idleMs, 60_000));
    this.sweeper.unref();
  }

  private static configKey(config: McpServerConnectionConfig): string {
    return createHash('sha256').update(JSON.stringify(config)).digest('hex');
  }

  async acquire(config: McpServerConnectionConfig, signal?: AbortSignal): Promise<McpConnection> {
    const key = McpConnectionPool.configKey(config);
    const existing = this.entries.get(config.id);
    if (existing && existing.key === key) {
      existing.lastUsed = Date.now();
      if (existing.connecting) return existing.connecting;
      if (existing.connection.connected) return existing.connection;
    }
    if (existing) {
      this.entries.delete(config.id);
      await existing.connection.close();
    }
    const connection = new McpConnection(config, this.policy, this.fetchOverride);
    const entry: PoolEntry = { key, connection, lastUsed: Date.now(), connecting: null };
    entry.connecting = connection
      .connect(signal)
      .then(() => connection)
      .finally(() => {
        entry.connecting = null;
      });
    this.entries.set(config.id, entry);
    try {
      return await entry.connecting;
    } catch (error) {
      this.entries.delete(config.id);
      throw error;
    }
  }

  /** Drops a connection after a failure so the next call reconnects. */
  async invalidate(serverId: string): Promise<void> {
    const entry = this.entries.get(serverId);
    if (!entry) return;
    this.entries.delete(serverId);
    await entry.connection.close();
  }

  private async sweep(): Promise<void> {
    const now = Date.now();
    for (const [id, entry] of this.entries) {
      if (!entry.connecting && now - entry.lastUsed > this.idleMs) {
        this.entries.delete(id);
        await entry.connection.close();
      }
    }
  }

  async closeAll(): Promise<void> {
    clearInterval(this.sweeper);
    const all = [...this.entries.values()];
    this.entries.clear();
    await Promise.all(all.map((e) => e.connection.close()));
  }
}

export interface DiscoveryResult {
  serverName: string | null;
  serverVersion: string | null;
  tools: Awaited<ReturnType<McpConnection['listTools']>>;
  durationMs: number;
}

/** Connects with a fresh connection, discovers tools and disconnects (used for connection tests). */
export async function discoverServer(
  config: McpServerConnectionConfig,
  policy: OutboundPolicy,
  signal?: AbortSignal,
  fetchOverride?: FetchLike,
): Promise<DiscoveryResult> {
  const started = Date.now();
  const connection = new McpConnection(config, policy, fetchOverride);
  try {
    await connection.connect(signal);
    const info = connection.serverInfo();
    const tools = await connection.listTools(signal);
    return {
      serverName: info.name,
      serverVersion: info.version,
      tools,
      durationMs: Date.now() - started,
    };
  } finally {
    await connection.close();
  }
}
