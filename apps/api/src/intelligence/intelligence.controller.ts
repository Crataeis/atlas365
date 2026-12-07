import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  impactAssessmentSchema,
  intelligenceItemDetailSchema,
  intelligenceItemQuery,
  intelligenceItemSchema,
  intelligenceSourceSchema,
  intelligenceSummarySchema,
  intelligenceSyncResultSchema,
  notificationListSchema,
  pagedSchema,
  updateIntelligenceSourceInput,
  type ImpactAssessment,
  type IntelligenceItem,
  type IntelligenceItemDetail,
  type IntelligenceSource,
  type IntelligenceSummary,
  type IntelligenceSyncResult,
  type NotificationList,
  type Paged,
} from '@atlas365/shared-types';
import { CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthenticatedUser } from '../common/request-context.js';
import { assertUuid, parseOrThrow } from '../common/zod.js';
import { IntelligenceService } from './intelligence.service.js';

@ApiTags('intelligence')
@Controller('intelligence')
@RequirePermissions('intelligence:read')
export class IntelligenceController {
  constructor(private readonly intelligence: IntelligenceService) {}

  @Get('summary')
  @ApiOkResponse({ standardSchema: intelligenceSummarySchema })
  summary(): Promise<IntelligenceSummary> {
    return this.intelligence.summary();
  }

  @Get('items')
  @ApiOkResponse({ standardSchema: pagedSchema(intelligenceItemSchema) })
  items(@Query() query: unknown): Promise<Paged<IntelligenceItem>> {
    return this.intelligence.listItems(parseOrThrow(intelligenceItemQuery, query));
  }

  @Get('items/:id')
  @ApiOkResponse({ standardSchema: intelligenceItemDetailSchema })
  item(@Param('id') id: string): Promise<IntelligenceItemDetail> {
    return this.intelligence.itemDetail(assertUuid(id));
  }

  /** Generates an AI impact assessment (sends the item and retrieved evidence to the approved AI provider). */
  @Post('items/:id/assessments')
  @RequirePermissions('intelligence:read', 'assistant:use')
  @ApiOkResponse({ standardSchema: impactAssessmentSchema })
  assess(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ImpactAssessment> {
    return this.intelligence.assess(user, assertUuid(id));
  }

  @Get('sources')
  @ApiOkResponse({ standardSchema: z.array(intelligenceSourceSchema) })
  sources(): Promise<IntelligenceSource[]> {
    return this.intelligence.listSources();
  }

  @Patch('sources/:id')
  @RequirePermissions('intelligence:manage')
  @ApiOkResponse({ standardSchema: intelligenceSourceSchema })
  updateSource(
    @Param('id') id: string,
    @Body({ schema: updateIntelligenceSourceInput }) body: unknown,
  ): Promise<IntelligenceSource> {
    return this.intelligence.updateSource(
      assertUuid(id),
      parseOrThrow(updateIntelligenceSourceInput, body),
    );
  }

  @Post('sources/:id/sync')
  @RequirePermissions('intelligence:manage')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: intelligenceSyncResultSchema })
  sync(@Param('id') id: string): Promise<IntelligenceSyncResult> {
    return this.intelligence.sync(assertUuid(id));
  }
}

const markReadInput = z.object({
  ids: z.array(z.uuid()).max(500).optional(),
  all: z.boolean().optional(),
});

@ApiTags('notifications')
@Controller('notifications')
@RequirePermissions('intelligence:read')
export class NotificationsController {
  constructor(private readonly intelligence: IntelligenceService) {}

  @Get()
  @ApiOkResponse({ standardSchema: notificationListSchema })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ): Promise<NotificationList> {
    const n = Math.min(Math.max(Number(limit ?? 50) || 50, 1), 200);
    return this.intelligence.notifications(user.id, n);
  }

  @Post('read')
  @HttpCode(204)
  async read(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: markReadInput }) body: unknown,
  ): Promise<void> {
    const input = parseOrThrow(markReadInput, body);
    await this.intelligence.markRead(user.id, input.all ? 'all' : (input.ids ?? []));
  }
}
