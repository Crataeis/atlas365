import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { aiModels, aiProviders, and, asc, eq, ne, type DatabaseHandle } from '@atlas365/database';
import type { AiModel, CreateAiModelInput, UpdateAiModelInput } from '@atlas365/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { DATABASE } from '../common/tokens.js';

type ModelRow = typeof aiModels.$inferSelect;
type ProviderRow = typeof aiProviders.$inferSelect;

export interface ResolvedModel {
  model: ModelRow;
  provider: ProviderRow;
}

@Injectable()
export class AiModelsService {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    private readonly audit: AuditService,
  ) {}

  private toDto(model: ModelRow, provider: ProviderRow): AiModel {
    return {
      id: model.id,
      providerId: model.providerId,
      providerName: provider.name,
      displayName: model.displayName,
      deploymentName: model.deploymentName,
      purpose: model.purpose as AiModel['purpose'],
      supportsStructuredOutput: model.supportsStructuredOutput,
      maxOutputTokens: model.maxOutputTokens,
      inputCostPerMillionTokens: model.inputCostPerMillionTokens,
      outputCostPerMillionTokens: model.outputCostPerMillionTokens,
      isDefault: model.isDefault,
      enabled: model.enabled,
      available: model.enabled && provider.enabled && provider.dataProcessingApproved,
      createdAt: model.createdAt.toISOString(),
      updatedAt: model.updatedAt.toISOString(),
    };
  }

  async list(onlyAvailable = false, purpose?: 'chat' | 'embedding'): Promise<AiModel[]> {
    const rows = await this.database.db
      .select({ model: aiModels, provider: aiProviders })
      .from(aiModels)
      .innerJoin(aiProviders, eq(aiModels.providerId, aiProviders.id))
      .orderBy(asc(aiProviders.name), asc(aiModels.displayName));
    const dtos = rows.map((r) => this.toDto(r.model, r.provider));
    return dtos.filter(
      (d) => (!onlyAvailable || d.available) && (!purpose || d.purpose === purpose),
    );
  }

  async resolve(id: string): Promise<ResolvedModel> {
    const [row] = await this.database.db
      .select({ model: aiModels, provider: aiProviders })
      .from(aiModels)
      .innerJoin(aiProviders, eq(aiModels.providerId, aiProviders.id))
      .where(eq(aiModels.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('AI model not found');
    return row;
  }

  /** Picks the requested model, else the default, else the first available model. */
  async resolveForChat(requestedId: string | null | undefined): Promise<ResolvedModel | null> {
    const rows = await this.database.db
      .select({ model: aiModels, provider: aiProviders })
      .from(aiModels)
      .innerJoin(aiProviders, eq(aiModels.providerId, aiProviders.id))
      .where(
        and(
          eq(aiModels.enabled, true),
          eq(aiProviders.enabled, true),
          eq(aiModels.purpose, 'chat'),
        ),
      );
    if (requestedId) {
      const match = rows.find((r) => r.model.id === requestedId);
      if (match) return match;
    }
    const usable = rows.filter((r) => r.provider.dataProcessingApproved);
    return (
      usable.find((r) => r.model.isDefault) ??
      usable[0] ??
      rows.find((r) => r.model.isDefault) ??
      rows[0] ??
      null
    );
  }

  async create(input: CreateAiModelInput): Promise<AiModel> {
    const [provider] = await this.database.db
      .select()
      .from(aiProviders)
      .where(eq(aiProviders.id, input.providerId))
      .limit(1);
    if (!provider) throw new BadRequestException('Provider not found');
    const model = await this.database.db.transaction(async (tx) => {
      if (input.isDefault) {
        await tx
          .update(aiModels)
          .set({ isDefault: false })
          .where(and(eq(aiModels.isDefault, true), eq(aiModels.purpose, input.purpose)));
      }
      const [created] = await tx
        .insert(aiModels)
        .values({
          providerId: input.providerId,
          displayName: input.displayName,
          deploymentName: input.deploymentName,
          purpose: input.purpose,
          supportsStructuredOutput: input.supportsStructuredOutput,
          maxOutputTokens: input.maxOutputTokens ?? null,
          inputCostPerMillionTokens: input.inputCostPerMillionTokens ?? null,
          outputCostPerMillionTokens: input.outputCostPerMillionTokens ?? null,
          isDefault: input.isDefault,
          enabled: input.enabled,
        })
        .returning()
        .catch((e: unknown) => {
          if (String((e as { cause?: { code?: string } }).cause?.code) === '23505') {
            throw new ConflictException('This deployment is already registered for the provider');
          }
          throw e;
        });
      return created!;
    });
    await this.audit.record({
      action: 'ai_model.created',
      targetType: 'ai_model',
      targetId: model.id,
      details: { deploymentName: model.deploymentName, providerId: model.providerId },
    });
    return this.toDto(model, provider);
  }

  async update(id: string, input: UpdateAiModelInput): Promise<AiModel> {
    const { provider, model: current } = await this.resolve(id);
    const model = await this.database.db.transaction(async (tx) => {
      if (input.isDefault) {
        await tx
          .update(aiModels)
          .set({ isDefault: false })
          .where(
            and(
              eq(aiModels.isDefault, true),
              eq(aiModels.purpose, current.purpose),
              ne(aiModels.id, id),
            ),
          );
      }
      const [updated] = await tx
        .update(aiModels)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(aiModels.id, id))
        .returning();
      return updated!;
    });
    await this.audit.record({
      action: 'ai_model.updated',
      targetType: 'ai_model',
      targetId: id,
      details: { changed: Object.keys(input) },
    });
    return this.toDto(model, provider);
  }

  async remove(id: string): Promise<void> {
    await this.resolve(id);
    await this.database.db.delete(aiModels).where(eq(aiModels.id, id));
    await this.audit.record({ action: 'ai_model.deleted', targetType: 'ai_model', targetId: id });
  }
}
