import { and, eq, mcpServers, mcpTools, type AtlasDatabase } from '@atlas365/database';
import { McpConnection } from '@atlas365/mcp-client';
import type { FetchLike, OutboundPolicy } from '@atlas365/security';

/**
 * Reads Microsoft Learn pages through the configured Microsoft Learn MCP server, using a tool that
 * discovery identified as a `fetch` capability and that is on the server's allowlist.
 */
export function createLearnPageFetcher(
  db: AtlasDatabase,
  policy: OutboundPolicy,
  fetchOverride?: FetchLike,
): (url: string) => Promise<string> {
  return async (url: string) => {
    const [server] = await db
      .select()
      .from(mcpServers)
      .where(eq(mcpServers.role, 'microsoft-learn'))
      .limit(1);
    if (!server || !server.enabled)
      throw new Error('The Microsoft Learn MCP server is not configured or disabled');
    if (server.authType !== 'none')
      throw new Error('Authenticated Learn servers are not supported for intelligence sync');
    const tools = await db
      .select()
      .from(mcpTools)
      .where(
        and(
          eq(mcpTools.serverId, server.id),
          eq(mcpTools.allowed, true),
          eq(mcpTools.capability, 'fetch'),
        ),
      );
    const tool = tools[0];
    if (!tool)
      throw new Error(
        'No allowed document fetch tool on the Microsoft Learn server (run a connection test first)',
      );
    const connection = new McpConnection(
      {
        id: server.id,
        name: server.name,
        endpoint: server.endpoint,
        transport: server.transport as 'streamable-http' | 'sse',
        authType: 'none',
        timeoutMs: Math.max(server.timeoutMs, 30_000),
        maxResponseBytes: Math.max(server.maxResponseBytes, 8 * 1024 * 1024),
      },
      policy,
      fetchOverride,
    );
    try {
      await connection.connect();
      const result = await connection.callTool(tool.name, { url }, new Set([tool.name]));
      if (result.isError || !result.text.trim())
        throw new Error(`Learn page could not be retrieved: ${result.text.slice(0, 200)}`);
      return result.text;
    } finally {
      await connection.close();
    }
  };
}
