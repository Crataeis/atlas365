import { Controller, Get, Inject, NotFoundException, Param } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  asc,
  conversations,
  eq,
  researchRuns,
  toolExecutions,
  type DatabaseHandle,
} from '@atlas365/database';
import {
  classificationSchema,
  researchActivitySchema,
  researchRunSchema,
  verificationSummarySchema,
  type ResearchRun,
} from '@atlas365/shared-types';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthenticatedUser } from '../common/request-context.js';
import { DATABASE } from '../common/tokens.js';
import { assertUuid, toIso } from '../common/zod.js';

/** Traceability: the full research log (activities, tool executions, verification) of an answer. */
@ApiTags('research runs')
@Controller('research-runs')
@RequirePermissions('assistant:use')
export class ResearchRunsController {
  constructor(@Inject(DATABASE) private readonly database: DatabaseHandle) {}

  @Get(':id')
  @ApiOkResponse({ standardSchema: researchRunSchema })
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string): Promise<ResearchRun> {
    const [row] = await this.database.db
      .select({ run: researchRuns, ownerId: conversations.ownerId })
      .from(researchRuns)
      .innerJoin(conversations, eq(researchRuns.conversationId, conversations.id))
      .where(eq(researchRuns.id, assertUuid(id)))
      .limit(1);
    if (!row || (row.ownerId !== user.id && !user.permissions.has('research-runs:read-all'))) {
      throw new NotFoundException('Research run not found');
    }
    const run = row.run;
    const tools = await this.database.db
      .select()
      .from(toolExecutions)
      .where(eq(toolExecutions.researchRunId, run.id))
      .orderBy(asc(toolExecutions.startedAt));
    const classification = classificationSchema.safeParse(run.classification);
    const verification = verificationSummarySchema.safeParse(run.verification);
    const activities = z.array(researchActivitySchema).safeParse(run.activities);
    return {
      id: run.id,
      conversationId: run.conversationId,
      assistantMessageId: run.assistantMessageId,
      status: run.status as ResearchRun['status'],
      profileKey: run.profileKey,
      modelId: run.modelId,
      classification: classification.success ? classification.data : null,
      activities: activities.success ? activities.data : [],
      toolExecutions: tools.map((t) => ({
        id: t.id,
        serverName: t.serverName,
        toolName: t.toolName,
        status: t.status as 'succeeded' | 'failed' | 'blocked',
        durationMs: t.durationMs,
        resultCount: t.resultCount,
        responseBytes: t.responseBytes,
        error: t.error,
        startedAt: t.startedAt.toISOString(),
      })),
      verification: verification.success ? verification.data : null,
      tokenUsage:
        run.inputTokens !== null && run.outputTokens !== null
          ? { inputTokens: run.inputTokens, outputTokens: run.outputTokens }
          : null,
      correlationId: run.correlationId,
      durationMs: run.durationMs,
      error: run.status === 'failed' ? 'The research run failed' : null,
      startedAt: run.startedAt.toISOString(),
      finishedAt: toIso(run.finishedAt),
    };
  }
}
