import { createHash } from 'node:crypto';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { createChatProvider, type AiClient } from '@atlas365/ai-providers';
import type { FetchLike, OutboundPolicy } from '@atlas365/security';
import type { aiProviders } from '@atlas365/database';
import { AI_FETCH_OVERRIDE, OUTBOUND_POLICY } from '../common/tokens.js';
import { AiProvidersService } from './ai-providers.service.js';

type ProviderRow = typeof aiProviders.$inferSelect;

/**
 * Creates and caches provider clients. The cache key includes the provider's configuration and
 * key fingerprint, so changes take effect immediately.
 */
@Injectable()
export class ProviderRegistry {
  private readonly cache = new Map<string, { key: string; provider: AiClient }>();

  constructor(
    private readonly providers: AiProvidersService,
    @Inject(OUTBOUND_POLICY) private readonly policy: OutboundPolicy,
    @Inject(AI_FETCH_OVERRIDE) private readonly fetchOverride: FetchLike | null,
  ) {}

  /**
   * Returns a client for the provider. With `requireApproval`, refuses providers for which data
   * processing has not been approved by an administrator.
   */
  get(row: ProviderRow, options: { requireApproval: boolean }): AiClient {
    if (options.requireApproval && !row.dataProcessingApproved) {
      throw new ForbiddenException(
        `Data processing has not been approved for AI provider "${row.name}". An administrator must approve it before content can be sent.`,
      );
    }
    const apiKey = row.authType === 'api-key' ? this.providers.resolveApiKey(row) : undefined;
    const key = createHash('sha256')
      .update(
        JSON.stringify([
          row.type,
          row.endpoint,
          row.authType,
          apiKey ?? '',
          row.updatedAt.toISOString(),
        ]),
      )
      .digest('hex');
    const cached = this.cache.get(row.id);
    if (cached && cached.key === key) return cached.provider;
    const provider = createChatProvider({
      type: row.type as 'azure-openai' | 'openai-compatible',
      endpoint: row.endpoint,
      authType: row.authType as 'api-key' | 'entra-id' | 'none',
      apiKey,
      outboundPolicy: this.policy,
      ...(this.fetchOverride ? { fetch: this.fetchOverride } : {}),
    });
    this.cache.set(row.id, { key, provider });
    return provider;
  }
}
