import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import type { Logger } from 'pino';
import type { AtlasConfig } from '@atlas365/configuration';
import { aiModels, aiProviders, asc, count, eq, type DatabaseHandle } from '@atlas365/database';
import {
  validateOutboundUrl,
  OutboundRequestBlockedError,
  type OutboundPolicy,
} from '@atlas365/security';
import type {
  AiProvider,
  CreateAiProviderInput,
  UpdateAiProviderInput,
} from '@atlas365/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { RequestContext } from '../common/request-context.js';
import { SecretsService } from '../common/secrets.service.js';
import { ATLAS_CONFIG, DATABASE, LOGGER, OUTBOUND_POLICY } from '../common/tokens.js';
import { toIso } from '../common/zod.js';

type ProviderRow = typeof aiProviders.$inferSelect;

export const apiKeyContext = (providerId: string) => `ai_providers:${providerId}:api_key`;

@Injectable()
export class AiProvidersService implements OnModuleInit {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    @Inject(ATLAS_CONFIG) private readonly config: AtlasConfig,
    @Inject(OUTBOUND_POLICY) private readonly policy: OutboundPolicy,
    @Inject(LOGGER) private readonly logger: Logger,
    private readonly secrets: SecretsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Optional first-start bootstrap from environment variables (AZURE_OPENAI_*). The API key stays
   * in the environment (referenced, not copied). Data processing approval must be given
   * explicitly with AZURE_OPENAI_DATA_PROCESSING_APPROVED=true or later in the UI.
   */
  async onModuleInit(): Promise<void> {
    const boot = this.config.bootstrapAzureOpenAi;
    if (!boot) return;
    const [existing] = await this.database.db.select({ value: count() }).from(aiProviders);
    if ((existing?.value ?? 0) > 0) return;
    await this.database.db.transaction(async (tx) => {
      const [provider] = await tx
        .insert(aiProviders)
        .values({
          name: 'Azure OpenAI',
          type: 'azure-openai',
          endpoint: boot.endpoint,
          authType: boot.auth,
          apiKeyEnvVar: boot.auth === 'api-key' ? 'AZURE_OPENAI_API_KEY' : null,
          enabled: true,
          dataProcessingApproved: boot.dataProcessingApproved,
          dataProcessingApprovedAt: boot.dataProcessingApproved ? new Date() : null,
          dataProcessingNotes: boot.dataProcessingApproved
            ? 'Approved through AZURE_OPENAI_DATA_PROCESSING_APPROVED at deployment time.'
            : null,
        })
        .returning();
      await tx.insert(aiModels).values({
        providerId: provider!.id,
        displayName: boot.deployment,
        deploymentName: boot.deployment,
        isDefault: true,
      });
    });
    this.logger.info('Bootstrapped Azure OpenAI provider from environment configuration');
    await this.audit.record({
      action: 'ai_provider.bootstrapped',
      actor: null,
      targetType: 'ai_provider',
    });
  }

  toDto(row: ProviderRow): AiProvider {
    const envConfigured = !!row.apiKeyEnvVar && !!process.env[row.apiKeyEnvVar];
    return {
      id: row.id,
      name: row.name,
      type: row.type as AiProvider['type'],
      endpoint: row.endpoint,
      authType: row.authType as AiProvider['authType'],
      apiKeyConfigured: !!row.apiKeyEncrypted || envConfigured,
      secretSource: row.apiKeyEncrypted ? 'database' : row.apiKeyEnvVar ? 'environment' : null,
      apiKeyEnvVar: row.apiKeyEnvVar,
      enabled: row.enabled,
      dataProcessingApproved: row.dataProcessingApproved,
      dataProcessingApprovedBy: row.dataProcessingApprovedBy,
      dataProcessingApprovedAt: toIso(row.dataProcessingApprovedAt),
      dataProcessingNotes: row.dataProcessingNotes,
      allowAttachmentContent: row.allowAttachmentContent,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(): Promise<AiProvider[]> {
    const rows = await this.database.db.select().from(aiProviders).orderBy(asc(aiProviders.name));
    return rows.map((r) => this.toDto(r));
  }

  async getRow(id: string): Promise<ProviderRow> {
    const [row] = await this.database.db
      .select()
      .from(aiProviders)
      .where(eq(aiProviders.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('AI provider not found');
    return row;
  }

  /** Resolves the plain-text API key for runtime use. Never exposed through the API. */
  resolveApiKey(row: ProviderRow): string | undefined {
    if (row.apiKeyEncrypted)
      return this.secrets.decrypt(row.apiKeyEncrypted, apiKeyContext(row.id));
    if (row.apiKeyEnvVar) return process.env[row.apiKeyEnvVar] || undefined;
    return undefined;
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

  private validateAuth(type: string, authType: string, hasKey: boolean): void {
    if (authType === 'entra-id' && type !== 'azure-openai') {
      throw new BadRequestException(
        'Microsoft Entra ID authentication is only supported for Azure OpenAI',
      );
    }
    if (authType === 'api-key' && !hasKey) {
      throw new BadRequestException(
        'An API key or an environment variable reference is required for api-key authentication',
      );
    }
  }

  async create(input: CreateAiProviderInput): Promise<AiProvider> {
    this.validateEndpoint(input.endpoint);
    this.validateAuth(input.type, input.authType, !!input.apiKey || !!input.apiKeyEnvVar);
    const userId = RequestContext.get()?.user?.id ?? null;
    const row = await this.database.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(aiProviders)
        .values({
          name: input.name,
          type: input.type,
          endpoint: input.endpoint,
          authType: input.authType,
          apiKeyEnvVar: input.apiKey ? null : (input.apiKeyEnvVar ?? null),
          enabled: input.enabled,
          dataProcessingApproved: input.dataProcessingApproved,
          dataProcessingApprovedBy: input.dataProcessingApproved ? userId : null,
          dataProcessingApprovedAt: input.dataProcessingApproved ? new Date() : null,
          dataProcessingNotes: input.dataProcessingNotes ?? null,
          allowAttachmentContent: input.allowAttachmentContent,
        })
        .returning()
        .catch((e: unknown) => {
          if (String((e as { cause?: { code?: string } }).cause?.code) === '23505')
            throw new ConflictException('A provider with this name already exists');
          throw e;
        });
      if (input.apiKey && input.authType === 'api-key') {
        const [updated] = await tx
          .update(aiProviders)
          .set({ apiKeyEncrypted: this.secrets.encrypt(input.apiKey, apiKeyContext(created!.id)) })
          .where(eq(aiProviders.id, created!.id))
          .returning();
        return updated!;
      }
      return created!;
    });
    await this.audit.record({
      action: 'ai_provider.created',
      targetType: 'ai_provider',
      targetId: row.id,
      details: {
        name: row.name,
        type: row.type,
        authType: row.authType,
        dataProcessingApproved: row.dataProcessingApproved,
      },
    });
    return this.toDto(row);
  }

  async update(id: string, input: UpdateAiProviderInput): Promise<AiProvider> {
    const current = await this.getRow(id);
    if (input.endpoint) this.validateEndpoint(input.endpoint);
    const authType = input.authType ?? current.authType;
    const willHaveKey =
      input.apiKey !== undefined
        ? input.apiKey !== null
        : input.apiKeyEnvVar !== undefined
          ? input.apiKeyEnvVar !== null || !!current.apiKeyEncrypted
          : !!current.apiKeyEncrypted || !!current.apiKeyEnvVar;
    this.validateAuth(current.type, authType, willHaveKey);
    const userId = RequestContext.get()?.user?.id ?? null;

    const set: Partial<typeof aiProviders.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.endpoint !== undefined) set.endpoint = input.endpoint;
    if (input.authType !== undefined) set.authType = input.authType;
    if (input.enabled !== undefined) set.enabled = input.enabled;
    if (input.allowAttachmentContent !== undefined)
      set.allowAttachmentContent = input.allowAttachmentContent;
    if (input.dataProcessingNotes !== undefined)
      set.dataProcessingNotes = input.dataProcessingNotes;
    if (input.apiKey !== undefined) {
      set.apiKeyEncrypted =
        input.apiKey === null ? null : this.secrets.encrypt(input.apiKey, apiKeyContext(id));
      if (input.apiKey !== null) set.apiKeyEnvVar = null;
    }
    if (input.apiKeyEnvVar !== undefined) {
      set.apiKeyEnvVar = input.apiKeyEnvVar;
      if (input.apiKeyEnvVar !== null && input.apiKey === undefined) set.apiKeyEncrypted = null;
    }
    if (authType !== 'api-key') {
      set.apiKeyEncrypted = null;
      set.apiKeyEnvVar = null;
    }
    if (
      input.dataProcessingApproved !== undefined &&
      input.dataProcessingApproved !== current.dataProcessingApproved
    ) {
      set.dataProcessingApproved = input.dataProcessingApproved;
      set.dataProcessingApprovedBy = input.dataProcessingApproved ? userId : null;
      set.dataProcessingApprovedAt = input.dataProcessingApproved ? new Date() : null;
    }
    // Changing where data is sent invalidates an earlier data-processing approval.
    if (
      input.endpoint !== undefined &&
      input.endpoint !== current.endpoint &&
      input.dataProcessingApproved === undefined
    ) {
      set.dataProcessingApproved = false;
      set.dataProcessingApprovedBy = null;
      set.dataProcessingApprovedAt = null;
    }
    const [row] = await this.database.db
      .update(aiProviders)
      .set(set)
      .where(eq(aiProviders.id, id))
      .returning();
    await this.audit.record({
      action: 'ai_provider.updated',
      targetType: 'ai_provider',
      targetId: id,
      details: {
        changed: Object.keys(input).map((k) => (k === 'apiKey' ? 'apiKey (value not logged)' : k)),
        dataProcessingApproved: row!.dataProcessingApproved,
      },
    });
    return this.toDto(row!);
  }

  async remove(id: string): Promise<void> {
    const row = await this.getRow(id);
    await this.database.db.delete(aiProviders).where(eq(aiProviders.id, id));
    await this.audit.record({
      action: 'ai_provider.deleted',
      targetType: 'ai_provider',
      targetId: id,
      details: { name: row.name },
    });
  }
}
