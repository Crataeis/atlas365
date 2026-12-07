import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  aiModelSchema,
  aiProviderSchema,
  EMBEDDING_DIMENSIONS,
  connectionTestResultSchema,
  createAiModelInput,
  createAiProviderInput,
  updateAiModelInput,
  updateAiProviderInput,
  type AiModel,
  type AiProvider,
  type ConnectionTestResult,
} from '@atlas365/shared-types';
import { RequirePermissions } from '../auth/decorators.js';
import { AuditService } from '../audit/audit.service.js';
import { assertUuid, parseOrThrow } from '../common/zod.js';
import { AiModelsService } from './ai-models.service.js';
import { AiProvidersService } from './ai-providers.service.js';
import { ProviderRegistry } from './provider-registry.service.js';

const testInput = z.object({ modelId: z.uuid().optional() });

@ApiTags('admin: ai')
@Controller('admin')
@RequirePermissions('ai-providers:manage')
export class AiAdminController {
  constructor(
    private readonly providers: AiProvidersService,
    private readonly models: AiModelsService,
    private readonly registry: ProviderRegistry,
    private readonly audit: AuditService,
  ) {}

  @Get('ai-providers')
  @ApiOkResponse({ standardSchema: z.array(aiProviderSchema) })
  listProviders(): Promise<AiProvider[]> {
    return this.providers.list();
  }

  @Post('ai-providers')
  @ApiOkResponse({ standardSchema: aiProviderSchema })
  createProvider(@Body({ schema: createAiProviderInput }) body: unknown): Promise<AiProvider> {
    return this.providers.create(parseOrThrow(createAiProviderInput, body));
  }

  @Patch('ai-providers/:id')
  @ApiOkResponse({ standardSchema: aiProviderSchema })
  updateProvider(
    @Param('id') id: string,
    @Body({ schema: updateAiProviderInput }) body: unknown,
  ): Promise<AiProvider> {
    return this.providers.update(assertUuid(id), parseOrThrow(updateAiProviderInput, body));
  }

  @Delete('ai-providers/:id')
  @HttpCode(204)
  async deleteProvider(@Param('id') id: string): Promise<void> {
    await this.providers.remove(assertUuid(id));
  }

  /** Sends a minimal test prompt ("Reply with ok") to verify endpoint, credentials and deployment. */
  @Post('ai-providers/:id/test')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: connectionTestResultSchema })
  async testProvider(
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ConnectionTestResult> {
    const { modelId } = parseOrThrow(testInput, body ?? {});
    const row = await this.providers.getRow(assertUuid(id));
    let deployment: string | undefined;
    if (modelId) {
      const resolved = await this.models.resolve(modelId);
      if (resolved.provider.id !== row.id)
        return { ok: false, message: 'Model does not belong to this provider', durationMs: 0 };
      deployment = resolved.model.deploymentName;
    } else {
      const [first] = await this.models
        .list(false, 'chat')
        .then((all) => all.filter((m) => m.providerId === row.id));
      deployment = first?.deploymentName;
    }
    if (!deployment)
      return {
        ok: false,
        message: 'Register a model/deployment for this provider first',
        durationMs: 0,
      };
    return this.runTest(row.id, deployment);
  }

  private async runTest(providerId: string, deployment: string): Promise<ConnectionTestResult> {
    const row = await this.providers.getRow(providerId);
    let result: ConnectionTestResult;
    try {
      const client = this.registry.get(row, { requireApproval: false });
      result = await client.testConnection(deployment, AbortSignal.timeout(30_000));
    } catch (error) {
      result = {
        ok: false,
        message: error instanceof Error ? error.message : 'Test failed',
        durationMs: 0,
      };
    }
    await this.audit.record({
      action: 'ai_provider.tested',
      targetType: 'ai_provider',
      targetId: providerId,
      outcome: result.ok ? 'success' : 'failure',
      details: { deployment, message: result.message.slice(0, 300) },
    });
    return result;
  }

  /** Embeds a short text and checks the vector size required by the knowledge index. */
  private async runEmbeddingTest(
    providerId: string,
    deployment: string,
  ): Promise<ConnectionTestResult> {
    const row = await this.providers.getRow(providerId);
    const started = Date.now();
    let result: ConnectionTestResult;
    try {
      const client = this.registry.get(row, { requireApproval: false });
      const { vectors } = await client.embed({
        model: deployment,
        input: ['Atlas365 connection test'],
        dimensions: EMBEDDING_DIMENSIONS,
        signal: AbortSignal.timeout(30_000),
      });
      result = {
        ok: true,
        message: `Embedding model "${deployment}" returned ${vectors[0]?.length} dimensions`,
        durationMs: Date.now() - started,
      };
    } catch (error) {
      result = {
        ok: false,
        message: error instanceof Error ? error.message : 'Test failed',
        durationMs: Date.now() - started,
      };
    }
    await this.audit.record({
      action: 'ai_model.tested',
      targetType: 'ai_provider',
      targetId: providerId,
      outcome: result.ok ? 'success' : 'failure',
      details: { deployment, message: result.message.slice(0, 300) },
    });
    return result;
  }

  @Get('ai-models')
  @ApiOkResponse({ standardSchema: z.array(aiModelSchema) })
  listModels(): Promise<AiModel[]> {
    return this.models.list();
  }

  @Post('ai-models')
  @ApiOkResponse({ standardSchema: aiModelSchema })
  createModel(@Body({ schema: createAiModelInput }) body: unknown): Promise<AiModel> {
    return this.models.create(parseOrThrow(createAiModelInput, body));
  }

  @Patch('ai-models/:id')
  @ApiOkResponse({ standardSchema: aiModelSchema })
  updateModel(
    @Param('id') id: string,
    @Body({ schema: updateAiModelInput }) body: unknown,
  ): Promise<AiModel> {
    return this.models.update(assertUuid(id), parseOrThrow(updateAiModelInput, body));
  }

  @Delete('ai-models/:id')
  @HttpCode(204)
  async deleteModel(@Param('id') id: string): Promise<void> {
    await this.models.remove(assertUuid(id));
  }

  @Post('ai-models/:id/test')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: connectionTestResultSchema })
  async testModel(@Param('id') id: string): Promise<ConnectionTestResult> {
    const { model, provider } = await this.models.resolve(assertUuid(id));
    if (model.purpose === 'embedding')
      return this.runEmbeddingTest(provider.id, model.deploymentName);
    return this.runTest(provider.id, model.deploymentName);
  }
}
