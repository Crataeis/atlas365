import OpenAI, { APIError, APIUserAbortError } from 'openai';
import type { FetchLike } from '@atlas365/security';
import {
  AiProviderError,
  type ChatProvider,
  type ChatRequest,
  type ChatStreamChunk,
  type EmbeddingProvider,
  type EmbeddingRequest,
  type EmbeddingResult,
  type ProviderTestResult,
  type StructuredRequest,
  type StructuredResult,
} from './types.js';

export interface OpenAiChatProviderOptions {
  kind: string;
  baseURL: string;
  /** Static key, async token provider (Entra ID) or undefined for unauthenticated endpoints. */
  apiKey: string | (() => Promise<string>) | undefined;
  fetch: FetchLike;
  timeoutMs: number;
  maxRetries?: number;
}

function mapError(error: unknown): AiProviderError {
  if (error instanceof AiProviderError) return error;
  if (error instanceof APIUserAbortError) return new AiProviderError('Request aborted', 'aborted');
  if (error instanceof APIError) {
    const status = error.status;
    // Provider error bodies can echo request content; only the status and a short message are kept.
    const msg = (error.message ?? 'AI provider error').slice(0, 300);
    if (status === 401 || status === 403)
      return new AiProviderError(`Authentication failed: ${msg}`, 'authentication', status);
    if (status === 429)
      return new AiProviderError(`Rate limited by provider: ${msg}`, 'rate_limited', status);
    if (status === 400 && /content.?filter|content management policy/i.test(msg)) {
      return new AiProviderError(
        'The request was blocked by the provider content filter',
        'content_filtered',
        status,
      );
    }
    if (status && status >= 400 && status < 500)
      return new AiProviderError(msg, 'bad_request', status);
    return new AiProviderError(msg, 'unavailable', status);
  }
  if (error instanceof Error && error.name === 'AbortError')
    return new AiProviderError('Request aborted', 'aborted');
  return new AiProviderError(
    error instanceof Error ? error.message : 'Unknown AI provider error',
    'unavailable',
  );
}

/**
 * Chat Completions based provider. Used for Azure OpenAI (v1 API) and any OpenAI-compatible
 * endpoint (OpenAI, Ollama, vLLM, LiteLLM, …).
 */
export class OpenAiChatProvider implements ChatProvider, EmbeddingProvider {
  readonly kind: string;
  private readonly client: OpenAI;

  constructor(options: OpenAiChatProviderOptions) {
    this.kind = options.kind;
    this.client = new OpenAI({
      baseURL: options.baseURL,
      apiKey: options.apiKey ?? 'not-required',
      fetch: options.fetch as never,
      timeout: options.timeoutMs,
      maxRetries: options.maxRetries ?? 2,
    });
  }

  async *streamChat(request: ChatRequest): AsyncIterable<ChatStreamChunk> {
    let stream;
    try {
      stream = await this.client.chat.completions.create(
        {
          model: request.model,
          messages: request.messages,
          stream: true,
          stream_options: { include_usage: true },
          ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
          ...(request.maxOutputTokens ? { max_completion_tokens: request.maxOutputTokens } : {}),
        },
        { signal: request.signal },
      );
    } catch (error) {
      throw mapError(error);
    }
    try {
      for await (const chunk of stream) {
        for (const choice of chunk.choices ?? []) {
          const text = choice.delta?.content;
          if (text) yield { type: 'text', text };
          if (choice.finish_reason) {
            if (choice.finish_reason === 'content_filter') {
              throw new AiProviderError(
                'The response was stopped by the provider content filter',
                'content_filtered',
              );
            }
            yield { type: 'finish', reason: choice.finish_reason };
          }
        }
        if (chunk.usage) {
          yield {
            type: 'usage',
            usage: {
              inputTokens: chunk.usage.prompt_tokens ?? 0,
              outputTokens: chunk.usage.completion_tokens ?? 0,
            },
          };
        }
      }
    } catch (error) {
      throw mapError(error);
    }
    // The SDK ends iteration silently when the request is aborted; surface it explicitly so callers
    // never mistake a stopped stream for a complete answer.
    if (request.signal?.aborted) throw new AiProviderError('Request aborted', 'aborted');
  }

  async completeStructured<T>(request: StructuredRequest<T>): Promise<StructuredResult<T>> {
    let completion;
    try {
      completion = await this.client.chat.completions.create(
        {
          model: request.model,
          messages: request.messages,
          ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
          ...(request.maxOutputTokens ? { max_completion_tokens: request.maxOutputTokens } : {}),
          response_format: request.strictSchema
            ? {
                type: 'json_schema',
                json_schema: { name: request.schemaName, schema: request.jsonSchema, strict: true },
              }
            : { type: 'json_object' },
        },
        { signal: request.signal },
      );
    } catch (error) {
      throw mapError(error);
    }
    const content = completion.choices[0]?.message?.content;
    if (!content) throw new AiProviderError('The model returned no content', 'invalid_output');
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new AiProviderError('The model returned invalid JSON', 'invalid_output');
    }
    let value: T;
    try {
      value = request.parse(parsed);
    } catch {
      throw new AiProviderError(
        'The model output did not match the expected schema',
        'invalid_output',
      );
    }
    return {
      value,
      usage: completion.usage
        ? {
            inputTokens: completion.usage.prompt_tokens ?? 0,
            outputTokens: completion.usage.completion_tokens ?? 0,
          }
        : null,
    };
  }

  /**
   * Creates embeddings. The `dimensions` parameter is sent (supported by text-embedding-3 models);
   * if the model rejects it, the request is retried without it and the native size is checked.
   */
  async embed(request: EmbeddingRequest): Promise<EmbeddingResult> {
    const call = async (withDimensions: boolean) =>
      this.client.embeddings.create(
        {
          model: request.model,
          input: request.input,
          encoding_format: 'float',
          ...(withDimensions ? { dimensions: request.dimensions } : {}),
        },
        { signal: request.signal },
      );
    let response;
    try {
      response = await call(true);
    } catch (error) {
      const mapped = mapError(error);
      if (mapped.code !== 'bad_request' || !/dimension/i.test(mapped.message)) throw mapped;
      try {
        response = await call(false);
      } catch (retryError) {
        throw mapError(retryError);
      }
    }
    const vectors = [...response.data]
      .sort((a, b) => a.index - b.index)
      .map((d) => d.embedding as number[]);
    if (vectors.length !== request.input.length) {
      throw new AiProviderError(
        'The provider returned a different number of embeddings than requested',
        'invalid_output',
      );
    }
    if (vectors.some((v) => v.length !== request.dimensions)) {
      throw new AiProviderError(
        `The embedding model returned vectors of size ${vectors[0]?.length}; ${request.dimensions} dimensions are required`,
        'invalid_output',
      );
    }
    return {
      vectors,
      usage: response.usage ? { inputTokens: response.usage.prompt_tokens ?? 0 } : null,
    };
  }

  async testConnection(model: string, signal?: AbortSignal): Promise<ProviderTestResult> {
    const started = Date.now();
    try {
      const completion = await this.client.chat.completions.create(
        {
          model,
          messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
          max_completion_tokens: 16,
        },
        { signal, maxRetries: 0 },
      );
      const ok = Array.isArray(completion.choices);
      return {
        ok,
        message: ok ? `Model "${model}" responded successfully` : 'Unexpected response shape',
        durationMs: Date.now() - started,
      };
    } catch (error) {
      const mapped = mapError(error);
      return { ok: false, message: mapped.message, durationMs: Date.now() - started };
    }
  }
}
