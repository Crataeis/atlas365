import type { StreamEvent } from '@atlas365/shared-types';

/** Parses a complete SSE response body into Atlas365 stream events. */
export function parseSse(body: string): StreamEvent[] {
  return body
    .split(/\r?\n\r?\n/)
    .map((block) =>
      block
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n'),
    )
    .filter(Boolean)
    .map((data) => JSON.parse(data) as StreamEvent);
}
