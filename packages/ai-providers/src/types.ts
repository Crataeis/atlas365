/**
 * Vendor-independent AI provider abstraction.
 *
 * The orchestrator depends only on these interfaces. Adding a provider (Anthropic, Gemini, …)
 * means implementing {@link ChatProvider} and registering it in the provider factory; no
 * orchestrator or API changes are required.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  /** Model identifier: Azure OpenAI deployment name or provider model name. */
  model: string;
  messages: ChatMessage[];
  temperature?: number | undefined;
  maxOutputTokens?: number | undefined;
  signal?: AbortSignal | undefined;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export type ChatStreamChunk =
  | { type: 'text'; text: string }
  | { type: 'usage'; usage: TokenUsage }
  | { type: 'finish'; reason: string | null };

export interface StructuredRequest<T> extends ChatRequest {
  schemaName: string;
  /** JSON Schema describing the expected object (strict mode compatible). */
  jsonSchema: Record<string, unknown>;
  /** Validates and converts the parsed JSON. Must throw on invalid input. */
  parse: (value: unknown) => T;
  /** When false the provider falls back to JSON mode plus validation. */
  strictSchema: boolean;
}

export interface StructuredResult<T> {
  value: T;
  usage: TokenUsage | null;
}

export interface ProviderTestResult {
  ok: boolean;
  message: string;
  durationMs: number;
}

export interface ChatProvider {
  readonly kind: string;
  streamChat(request: ChatRequest): AsyncIterable<ChatStreamChunk>;
  completeStructured<T>(request: StructuredRequest<T>): Promise<StructuredResult<T>>;
  testConnection(model: string, signal?: AbortSignal): Promise<ProviderTestResult>;
}

export interface EmbeddingRequest {
  model: string;
  input: string[];
  /** Required output dimensionality (the vector index uses a fixed size). */
  dimensions: number;
  signal?: AbortSignal | undefined;
}

export interface EmbeddingResult {
  vectors: number[][];
  usage: { inputTokens: number } | null;
}

export interface EmbeddingProvider {
  embed(request: EmbeddingRequest): Promise<EmbeddingResult>;
}

export class AiProviderError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'authentication'
      | 'rate_limited'
      | 'content_filtered'
      | 'bad_request'
      | 'unavailable'
      | 'invalid_output'
      | 'aborted',
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}
