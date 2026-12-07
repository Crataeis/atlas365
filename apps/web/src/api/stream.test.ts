import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StreamEvent } from '@atlas365/shared-types';
import { IDS, message, sse, streamResponse } from '../test/fixtures';
import { ApiError } from './errors';
import { parseStreamEvent, postEventStream } from './stream';

afterEach(() => vi.unstubAllGlobals());

describe('parseStreamEvent', () => {
  it('validates events against the shared schema', () => {
    expect(parseStreamEvent('{"type":"delta","text":"hi"}')).toEqual({ type: 'delta', text: 'hi' });
    expect(parseStreamEvent('{"type":"delta"}')).toBeNull();
    expect(parseStreamEvent('{"type":"unknown.event"}')).toBeNull();
    expect(parseStreamEvent('not json')).toBeNull();
  });
});

describe('postEventStream', () => {
  it('POSTs JSON and emits valid events, ignoring unknown ones', async () => {
    const final = message({ content: 'Final' });
    const body =
      sse({ type: 'delta', text: 'Fi' }) +
      sse({ type: 'something.new', foo: 1 }) +
      sse({ type: 'delta', text: 'nal' }) +
      sse({ type: 'completed', message: final });
    const fetchMock = vi.fn(async () =>
      streamResponse([body.slice(0, 25), body.slice(25, 90), body.slice(90)]),
    );
    vi.stubGlobal('fetch', fetchMock);

    const events: StreamEvent[] = [];
    await postEventStream({
      path: `/conversations/${IDS.conversation}/messages`,
      body: { content: 'Hello' },
      signal: new AbortController().signal,
      onEvent: (e) => events.push(e),
    });

    expect(events.map((e) => e.type)).toEqual(['delta', 'delta', 'completed']);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/conversations/${IDS.conversation}/messages`);
    expect(init.method).toBe('POST');
    expect(init.body).toBe(JSON.stringify({ content: 'Hello' }));
    expect((init.headers as Record<string, string>).Accept).toBe('text/event-stream');
  });

  it('throws ApiError with the JSON error body before the stream starts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              statusCode: 409,
              error: 'Conflict',
              message: 'No AI model is available.',
              correlationId: 'abc',
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    const promise = postEventStream({
      path: '/x',
      body: {},
      signal: new AbortController().signal,
      onEvent: () => undefined,
    });
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await promise.catch((error: ApiError) => {
      expect(error.status).toBe(409);
      expect(error.message).toBe('No AI model is available.');
      expect(error.correlationId).toBe('abc');
    });
  });
});
