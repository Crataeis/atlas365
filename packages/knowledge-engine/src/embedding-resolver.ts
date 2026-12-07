import {
  APPLICATION_SETTINGS_KEY,
  aiModels,
  aiProviders,
  applicationSettings,
  eq,
  type AtlasDatabase,
} from '@atlas365/database';
import { createChatProvider } from '@atlas365/ai-providers';
import type { FetchLike, OutboundPolicy } from '@atlas365/security';
import { EMBEDDING_DIMENSIONS, type DataClassification } from '@atlas365/shared-types';
import type { Embedder, EmbedderResolver } from './ingestion.js';

export interface EmbedderResolverOptions {
  db: AtlasDatabase;
  policy: OutboundPolicy;
  /** Decrypts a stored secret (AES-GCM, bound to `context`). */
  decryptSecret: (payload: string, context: string) => string;
  fetch?: FetchLike;
}

/** True when a provider may process content of this classification (data-processing rules). */
export function providerAllowsClassification(
  provider: { dataProcessingApproved: boolean; allowAttachmentContent: boolean },
  classification: DataClassification,
): boolean {
  if (!provider.dataProcessingApproved) return false;
  return classification === 'public' || provider.allowAttachmentContent;
}

/**
 * Builds the embedder used for indexing and query embedding from the configured embedding model
 * (application setting `embeddingModelId`). Content is only sent to the provider when its
 * data-processing approval covers the content classification.
 */
export function createEmbedderResolver(options: EmbedderResolverOptions): EmbedderResolver {
  return async (classification: DataClassification) => {
    const [settingsRow] = await options.db
      .select()
      .from(applicationSettings)
      .where(eq(applicationSettings.key, APPLICATION_SETTINGS_KEY))
      .limit(1);
    const modelId =
      (settingsRow?.value as { embeddingModelId?: string | null } | undefined)?.embeddingModelId ??
      null;
    if (!modelId)
      return { embedder: null, reason: 'No embedding model is configured (full-text search only)' };
    const [row] = await options.db
      .select({ model: aiModels, provider: aiProviders })
      .from(aiModels)
      .innerJoin(aiProviders, eq(aiModels.providerId, aiProviders.id))
      .where(eq(aiModels.id, modelId))
      .limit(1);
    if (!row || row.model.purpose !== 'embedding' || !row.model.enabled || !row.provider.enabled) {
      return { embedder: null, reason: 'The configured embedding model is not available' };
    }
    if (!providerAllowsClassification(row.provider, classification)) {
      return {
        embedder: null,
        reason: `The embedding provider "${row.provider.name}" is not approved for ${classification} content`,
      };
    }
    let apiKey: string | undefined;
    if (row.provider.authType === 'api-key') {
      apiKey = row.provider.apiKeyEncrypted
        ? options.decryptSecret(
            row.provider.apiKeyEncrypted,
            `ai_providers:${row.provider.id}:api_key`,
          )
        : row.provider.apiKeyEnvVar
          ? process.env[row.provider.apiKeyEnvVar]
          : undefined;
      if (!apiKey) return { embedder: null, reason: 'The embedding provider has no API key' };
    }
    const client = createChatProvider({
      type: row.provider.type as 'azure-openai' | 'openai-compatible',
      endpoint: row.provider.endpoint,
      authType: row.provider.authType as 'api-key' | 'entra-id' | 'none',
      apiKey,
      outboundPolicy: options.policy,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    const embedder: Embedder = {
      modelId: row.model.id,
      embed: async (texts, signal) =>
        (
          await client.embed({
            model: row.model.deploymentName,
            input: texts,
            dimensions: EMBEDDING_DIMENSIONS,
            signal,
          })
        ).vectors,
    };
    return { embedder, reason: null };
  };
}
