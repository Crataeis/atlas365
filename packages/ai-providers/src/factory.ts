import {
  DefaultAzureCredential,
  getBearerTokenProvider,
  type TokenCredential,
} from '@azure/identity';
import { createGuardedFetch, validateOutboundUrl, type OutboundPolicy } from '@atlas365/security';
import type { AiProviderAuthType, AiProviderType } from '@atlas365/shared-types';
import { OpenAiChatProvider } from './openai-chat-provider.js';
import type { ChatProvider, EmbeddingProvider } from './types.js';

export type AiClient = ChatProvider & EmbeddingProvider;

/** Scope for Microsoft Entra ID tokens for Azure OpenAI / Foundry (v1 API). */
export const AZURE_AI_TOKEN_SCOPE = 'https://ai.azure.com/.default';

export interface ProviderConnectionConfig {
  type: AiProviderType;
  endpoint: string;
  authType: AiProviderAuthType;
  /** Plain-text key, resolved by the caller from encrypted storage or the environment. */
  apiKey?: string | undefined;
  outboundPolicy: OutboundPolicy;
  timeoutMs?: number;
  /** Injected for tests; defaults to DefaultAzureCredential. */
  credential?: TokenCredential;
  /** Injected for tests; defaults to the SSRF-guarded fetch. */
  fetch?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
}

/**
 * Normalises an Azure OpenAI endpoint to the v1 API base URL.
 * Accepts `https://<resource>.openai.azure.com`, `.../openai`, or `.../openai/v1`.
 */
export function azureOpenAiBaseUrl(endpoint: string): string {
  const url = new URL(endpoint);
  let path = url.pathname.replace(/\/+$/, '');
  if (!/\/openai\/v1$/.test(path)) {
    path = path.replace(/\/openai$/, '');
    path = `${path}/openai/v1`;
  }
  url.pathname = `${path}/`;
  url.search = '';
  return url.toString();
}

let sharedCredential: TokenCredential | undefined;

export function createChatProvider(config: ProviderConnectionConfig): AiClient {
  validateOutboundUrl(config.endpoint, config.outboundPolicy);
  const timeoutMs = config.timeoutMs ?? 120_000;
  const fetchImpl =
    config.fetch ??
    createGuardedFetch({
      ...config.outboundPolicy,
      timeoutMs,
      maxResponseBytes: 20 * 1024 * 1024,
    });

  let apiKey: string | (() => Promise<string>) | undefined;
  switch (config.authType) {
    case 'api-key':
      if (!config.apiKey) throw new Error('No API key is configured for this provider');
      apiKey = config.apiKey;
      break;
    case 'entra-id': {
      if (config.type !== 'azure-openai')
        throw new Error('Entra ID authentication is only supported for Azure OpenAI');
      const credential = config.credential ?? (sharedCredential ??= new DefaultAzureCredential());
      apiKey = getBearerTokenProvider(credential, AZURE_AI_TOKEN_SCOPE);
      break;
    }
    case 'none':
      apiKey = undefined;
      break;
  }

  switch (config.type) {
    case 'azure-openai':
      return new OpenAiChatProvider({
        kind: 'azure-openai',
        baseURL: azureOpenAiBaseUrl(config.endpoint),
        apiKey,
        fetch: fetchImpl,
        timeoutMs,
      });
    case 'openai-compatible':
      return new OpenAiChatProvider({
        kind: 'openai-compatible',
        baseURL: config.endpoint,
        apiKey,
        fetch: fetchImpl,
        timeoutMs,
      });
  }
}
