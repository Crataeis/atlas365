import { BadRequestException, Body, Controller, Get, Patch, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  applicationSettingsSchema,
  auditLogQuery,
  auditLogSchema,
  pagedSchema,
  updateApplicationSettingsInput,
  type ApplicationSettings,
  type AuditLog,
  type Paged,
} from '@atlas365/shared-types';
import { AiModelsService } from '../ai/ai-models.service.js';
import { AuditService } from '../audit/audit.service.js';
import { RequirePermissions } from '../auth/decorators.js';
import { parseOrThrow } from '../common/zod.js';
import { AssistantProfilesService } from '../profiles/assistant-profiles.service.js';
import { AppSettingsService } from './app-settings.service.js';

@ApiTags('admin: settings')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly settings: AppSettingsService,
    private readonly audit: AuditService,
    private readonly profiles: AssistantProfilesService,
    private readonly models: AiModelsService,
  ) {}

  @Get('settings')
  @RequirePermissions('settings:read')
  @ApiOkResponse({ standardSchema: applicationSettingsSchema })
  getSettings(): Promise<ApplicationSettings> {
    return this.settings.get();
  }

  @Patch('settings')
  @RequirePermissions('settings:manage')
  @ApiOkResponse({ standardSchema: applicationSettingsSchema })
  async updateSettings(
    @Body({ schema: updateApplicationSettingsInput }) body: unknown,
  ): Promise<ApplicationSettings> {
    const input = parseOrThrow(updateApplicationSettingsInput, body);
    if (input.defaultProfileKey) await this.profiles.requireEnabled(input.defaultProfileKey);
    if (input.embeddingModelId) {
      const { model } = await this.models.resolve(input.embeddingModelId).catch(() => {
        throw new BadRequestException('embeddingModelId: Unknown model');
      });
      if (model.purpose !== 'embedding')
        throw new BadRequestException('embeddingModelId: The model is not an embedding model');
    }
    return this.settings.update(input);
  }

  @Get('audit-logs')
  @RequirePermissions('audit:read')
  @ApiOkResponse({ standardSchema: pagedSchema(auditLogSchema) })
  auditLogs(@Query() query: unknown): Promise<Paged<AuditLog>> {
    return this.audit.list(parseOrThrow(auditLogQuery, query));
  }
}
