/** Shape of an error body returned by the Atlas365 API. */
interface ApiErrorBody {
  statusCode?: unknown;
  error?: unknown;
  message?: unknown;
  correlationId?: unknown;
}

/** Error raised for any failed API call (HTTP error, network failure or invalid response). */
export class ApiError extends Error {
  /** HTTP status code, or 0 when the API could not be reached. */
  readonly status: number;
  /** Short error name, e.g. "Conflict". */
  readonly error: string;
  /** All messages returned by the API (validation errors can contain several). */
  readonly messages: string[];
  readonly correlationId: string | null;

  constructor(
    status: number,
    error: string,
    messages: string[],
    correlationId: string | null = null,
  ) {
    super(messages.length > 0 ? messages.join(' ') : error);
    this.name = 'ApiError';
    this.status = status;
    this.error = error;
    this.messages = messages.length > 0 ? messages : [error];
    this.correlationId = correlationId;
  }

  static fromBody(status: number, statusText: string, body: unknown): ApiError {
    const b = (body && typeof body === 'object' ? body : {}) as ApiErrorBody;
    const error = typeof b.error === 'string' && b.error ? b.error : statusText || `HTTP ${status}`;
    let messages: string[] = [];
    if (typeof b.message === 'string') messages = [b.message];
    else if (Array.isArray(b.message))
      messages = b.message.filter((m): m is string => typeof m === 'string');
    const correlationId = typeof b.correlationId === 'string' ? b.correlationId : null;
    return new ApiError(status, error, messages, correlationId);
  }

  static network(cause: unknown): ApiError {
    const err = new ApiError(0, 'Network error', [
      'The Atlas365 API could not be reached. Check your connection and try again.',
    ]);
    (err as { cause?: unknown }).cause = cause;
    return err;
  }
}

/** Human-readable message for any thrown value. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.messages.join(' ');
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred.';
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

/**
 * Splits API validation messages into messages for known form fields and the remaining ones.
 * Messages are matched when they start with the field name, e.g. "endpoint: Invalid URL".
 */
export function splitFieldErrors<F extends string>(
  error: unknown,
  fields: readonly F[],
): { fieldErrors: Partial<Record<F, string>>; otherMessages: string[] } {
  const fieldErrors: Partial<Record<F, string>> = {};
  const otherMessages: string[] = [];
  if (!error) return { fieldErrors, otherMessages };
  if (!(error instanceof ApiError)) return { fieldErrors, otherMessages: [errorMessage(error)] };
  for (const message of error.messages) {
    const field = fields.find((f) => new RegExp(`^${f}(\\b|[.:\\s])`, 'i').test(message));
    if (field && !fieldErrors[field]) {
      fieldErrors[field] = message.replace(new RegExp(`^${field}\\s*:?\\s*`, 'i'), '') || message;
    } else {
      otherMessages.push(message);
    }
  }
  return { fieldErrors, otherMessages };
}
