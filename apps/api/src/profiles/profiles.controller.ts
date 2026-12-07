import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  aiModelSchema,
  assistantProfileSchema,
  createAssistantProfileInput,
  updateAssistantProfileInput,
  type AiModel,
  type AssistantProfile,
} from '@atlas365/shared-types';
import { RequirePermissions } from '../auth/decorators.js';
import { AiModelsService } from '../ai/ai-models.service.js';
import { assertUuid, parseOrThrow } from '../common/zod.js';
import { AssistantProfilesService } from './assistant-profiles.service.js';

/** Options available to chat users (mode and model selectors). */
@ApiTags('assistant')
@Controller('assistant')
@RequirePermissions('assistant:use')
export class AssistantOptionsController {
  constructor(
    private readonly profiles: AssistantProfilesService,
    private readonly models: AiModelsService,
  ) {}

  @Get('profiles')
  @ApiOkResponse({ standardSchema: z.array(assistantProfileSchema) })
  listProfiles(): Promise<AssistantProfile[]> {
    return this.profiles.list(true);
  }

  @Get('models')
  @ApiOkResponse({ standardSchema: z.array(aiModelSchema) })
  listModels(): Promise<AiModel[]> {
    return this.models.list(true, 'chat');
  }
}

@ApiTags('admin: assistant profiles')
@Controller('admin/assistant-profiles')
@RequirePermissions('profiles:manage')
export class AssistantProfilesAdminController {
  constructor(private readonly profiles: AssistantProfilesService) {}

  @Get()
  @ApiOkResponse({ standardSchema: z.array(assistantProfileSchema) })
  list(): Promise<AssistantProfile[]> {
    return this.profiles.list(false);
  }

  @Post()
  @ApiOkResponse({ standardSchema: assistantProfileSchema })
  create(@Body({ schema: createAssistantProfileInput }) body: unknown): Promise<AssistantProfile> {
    return this.profiles.create(parseOrThrow(createAssistantProfileInput, body));
  }

  @Patch(':id')
  @ApiOkResponse({ standardSchema: assistantProfileSchema })
  update(
    @Param('id') id: string,
    @Body({ schema: updateAssistantProfileInput }) body: unknown,
  ): Promise<AssistantProfile> {
    return this.profiles.update(assertUuid(id), parseOrThrow(updateAssistantProfileInput, body));
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string): Promise<void> {
    await this.profiles.remove(assertUuid(id));
  }
}
