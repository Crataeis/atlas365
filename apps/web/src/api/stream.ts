import { streamEventSchema, type StreamEvent } from '@atlas365/shared-types';
import { ApiError } from './errors';
import { apiFetch } from './http';
import { SseParser } from './sse';

export interface StreamRequest {
  path: string;
  body: unknown;
  signal: AbortSignal;
  onEvent: (event: StreamEvent) => void;
}

/** Parses the data of one SSE message into a validated stream event, or `null` when unknown/invalid. */
export function parseStreamEvent(data: string): StreamEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  const result = streamEventSchema.safeParse(json);
  return result.success ? result.data : null;
}

/**
 * POSTs to a streaming endpoint and invokes `onEvent` for every valid stream event.
 * HTTP errors before the stream starts are thrown as {@link ApiError}; aborting the
 * signal rejects with an AbortError.
 */
export async function postEventStream({
  path,
  body,
  signal,
  onEvent,
}: StreamRequest): Promise<void> {
  const response = await apiFetch(path, {
    method: 'POST',
    body,
    signal,
    headers: { Accept: 'text/event-stream' },
  });
  if (!response.body) {
    throw new ApiError(response.status, 'Invalid response', [
      'The API did not return a response stream.',
    ]);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  const emit = (messages: ReturnType<SseParser['push']>) => {
    for (const message of messages) {
      const event = parseStreamEvent(message.data);
      if (event) onEvent(event);
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      emit(parser.push(decoder.decode(value, { stream: true })));
    }
    emit(parser.push(decoder.decode()));
    emit(parser.flush());
  } finally {
    reader.releaseLock();
  }
}
