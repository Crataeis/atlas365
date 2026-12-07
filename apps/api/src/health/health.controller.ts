import { Controller, Get, HttpCode, Inject, Res } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AtlasConfig } from '@atlas365/configuration';
import {
  aiModels,
  aiProviders,
  and,
  avg,
  count,
  conversations,
  eq,
  gte,
  isNotNull,
  messages,
  researchRuns,
  sql,
  sum,
  toolExecutions,
  type DatabaseHandle,
} from '@atlas365/database';
import { overviewSchema, type ComponentHealth, type Overview } from '@atlas365/shared-types';
import { CurrentUser, Public, RequirePermissions } from '../auth/decorators.js';
import type { AuthenticatedUser } from '../common/request-context.js';
import { ATLAS_CONFIG, DATABASE } from '../common/tokens.js';
import { toIso } from '../common/zod.js';
import { McpServersService } from '../mcp/mcp-servers.service.js';

export const APP_VERSION = '0.1.0';

@ApiTags('health')
@Controller()
export class HealthController {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    @Inject(ATLAS_CONFIG) private readonly config: AtlasConfig,
    private readonly mcp: McpServersService,
  ) {}

  /** Liveness: the process is running. */
  @Public()
  @Get('health/live')
  live() {
    return { status: 'ok' };
  }

  /** Readiness: the database is reachable. Returns 503 otherwise. */
  @Public()
  @Get('health/ready')
  @HttpCode(200)
  async ready(@Res({ passthrough: true }) res: Response) {
    try {
      await this.database.ping();
      return { status: 'ok', database: 'ok' };
    } catch {
      res.status(503);
      return { status: 'unavailable', database: 'down' };
    }
  }

  @Get('overview')
  @RequirePermissions('assistant:use')
  @ApiOkResponse({ standardSchema: overviewSchema })
  async overview(@CurrentUser() user: AuthenticatedUser): Promise<Overview> {
    const now = new Date().toISOString();
    const components: ComponentHealth[] = [];

    try {
      await this.database.ping();
      components.push({
        name: 'Database',
        status: 'ok',
        detail:
          this.database.driver === 'pglite'
            ? 'Embedded development database (PGlite)'
            : 'PostgreSQL',
        checkedAt: now,
      });
    } catch {
      components.push({
        name: 'Database',
        status: 'down',
        detail: 'Database is not reachable',
        checkedAt: now,
      });
    }

    const providers = await this.database.db
      .select({ p: aiProviders, models: count(aiModels.id) })
      .from(aiProviders)
      .leftJoin(aiModels, and(eq(aiModels.providerId, aiProviders.id), eq(aiModels.enabled, true)))
      .groupBy(aiProviders.id);
    const usable = providers.filter(
      (r) => r.p.enabled && r.p.dataProcessingApproved && r.models > 0,
    );
    components.push(
      providers.length === 0
        ? {
            name: 'AI provider',
            status: 'not_configured',
            detail: 'No AI provider has been configured',
            checkedAt: now,
          }
        : usable.length === 0
          ? {
              name: 'AI provider',
              status: 'degraded',
              detail:
                'No enabled provider with an approved data-processing configuration and a model',
              checkedAt: now,
            }
          : {
              name: 'AI provider',
              status: 'ok',
              detail: usable.map((u) => u.p.name).join(', '),
              checkedAt: now,
            },
    );

    const learn = await this.mcp.getMicrosoftLearn();
    if (!learn) {
      components.push({
        name: 'Microsoft Learn MCP',
        status: 'not_configured',
        detail: 'Not configured',
        checkedAt: now,
      });
    } else {
      const s = learn.server;
      components.push({
        name: 'Microsoft Learn MCP',
        status: !s.enabled
          ? 'degraded'
          : s.status === 'connected'
            ? 'ok'
            : s.status === 'error'
              ? 'down'
              : 'degraded',
        detail: !s.enabled
          ? 'Disabled'
          : s.status === 'connected'
            ? `Last successful connection ${toIso(s.lastConnectedAt)}`
            : s.status === 'error'
              ? (s.lastError ?? 'Connection failed')
              : 'Not checked yet (checked automatically on first use)',
        checkedAt: toIso(s.lastCheckedAt) ?? now,
      });
    }
    components.push({
      name: 'Background worker',
      status: this.config.redisUrl ? 'ok' : 'not_configured',
      detail: this.config.redisUrl
        ? 'Redis configured; health reported by worker logs'
        : 'REDIS_URL not configured (scheduled health checks and retention jobs disabled)',
      checkedAt: now,
    });

    let stats: Overview['stats'] = null;
    if (user.permissions.has('settings:read')) {
      const since = new Date(Date.now() - 30 * 24 * 3600_000);
      const db = this.database.db;
      const [[convs], [msgs], [runs], [tools], [failedTools], [citationFailures], [tokens]] =
        await Promise.all([
          db.select({ v: count() }).from(conversations),
          db.select({ v: count() }).from(messages),
          db
            .select({ v: count(), avgMs: avg(researchRuns.durationMs) })
            .from(researchRuns)
            .where(isNotNull(researchRuns.durationMs)),
          db.select({ v: count() }).from(toolExecutions),
          db
            .select({ v: count() })
            .from(toolExecutions)
            .where(sql`${toolExecutions.status} <> 'succeeded'`),
          db
            .select({ v: count() })
            .from(researchRuns)
            .where(
              sql`jsonb_array_length(coalesce(${researchRuns.verification} -> 'citationValidation' -> 'invalidCitationMarkersRemoved', '[]'::jsonb)) > 0`,
            ),
          db
            .select({
              input: sum(researchRuns.inputTokens),
              output: sum(researchRuns.outputTokens),
              cost: sum(researchRuns.estimatedCost),
            })
            .from(researchRuns)
            .where(gte(researchRuns.startedAt, since)),
        ]);
      stats = {
        conversations: convs?.v ?? 0,
        messages: msgs?.v ?? 0,
        researchRuns: runs?.v ?? 0,
        toolExecutions: tools?.v ?? 0,
        failedToolExecutions: failedTools?.v ?? 0,
        citationValidationFailures: citationFailures?.v ?? 0,
        averageResponseMs: runs?.avgMs ? Math.round(Number(runs.avgMs)) : null,
        tokensLast30Days: {
          input: Number(tokens?.input ?? 0),
          output: Number(tokens?.output ?? 0),
        },
        estimatedCostLast30Days: tokens?.cost != null ? Number(tokens.cost) : null,
      };
    }
    return { components, stats, version: APP_VERSION, environment: this.config.environment };
  }
}
