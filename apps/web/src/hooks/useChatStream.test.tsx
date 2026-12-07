import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ConversationDetail } from '@atlas365/shared-types';
import { IDS, activity, citation, message, sse, streamResponse } from '../test/fixtures';
import { queryKeys } from './queryKeys';
import { useChatStream } from './useChatStream';

afterEach(() => vi.unstubAllGlobals());

const userMessage = message({
  id: IDS.user,
  role: 'user',
  content: 'Question',
  researchRunId: null,
});

function setup(initialMessages = [] as ConversationDetail['messages']) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const detail: ConversationDetail = {
    id: IDS.conversation,
    title: 'Test',
    profileKey: 'general',
    modelId: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    messages: initialMessages,
  };
  queryClient.setQueryData(queryKeys.conversation(IDS.conversation), detail);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(() => useChatStream(), { wrapper }) };
}

const started = {
  type: 'run.started',
  runId: IDS.run,
  conversationId: IDS.conversation,
  userMessage,
  assistantMessageId: IDS.assistant,
};

describe('useChatStream', () => {
  it('streams a run and merges the persisted messages into the conversation cache', async () => {
    const final = message({ content: 'Final answer [1].', citations: [citation()] });
    const body = [
      sse(started),
      sse({ type: 'activity', activity: activity({ id: 'a1', status: 'running' }) }),
      sse({
        type: 'activity',
        activity: activity({
          id: 'a1',
          status: 'completed',
          finishedAt: '2026-12-01T10:00:01.000Z',
        }),
      }),
      sse({ type: 'delta', text: 'Final answer [1] [5].' }),
      sse({ type: 'completed', message: final }),
    ].join('');
    // Detail refetch after completion returns 404 here; the merged cache is what we assert on.
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/messages') ? streamResponse([body]) : new Response('{}', { status: 404 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { result, queryClient } = setup();

    let outcome: Awaited<ReturnType<typeof result.current.send>> | undefined;
    await act(async () => {
      outcome = await result.current.send(IDS.conversation, { content: 'Question' });
    });

    expect(outcome).toEqual({ started: true, error: null });
    expect(result.current.state.phase).toBe('idle');
    const cached = queryClient.getQueryData<ConversationDetail>(
      queryKeys.conversation(IDS.conversation),
    );
    expect(cached?.messages.map((m) => m.id)).toEqual([IDS.user, IDS.assistant]);
    expect(cached?.messages[1]?.content).toBe('Final answer [1].');
    expect(result.current.liveActivities[IDS.assistant]?.map((a) => a.status)).toEqual([
      'completed',
    ]);
  });

  it('keeps an HTTP error visible and reports that the message was not accepted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              statusCode: 409,
              error: 'Conflict',
              message: 'No AI model is available.',
            }),
            { status: 409 },
          ),
      ),
    );
    const { result } = setup();
    let outcome: Awaited<ReturnType<typeof result.current.send>> | undefined;
    await act(async () => {
      outcome = await result.current.send(IDS.conversation, { content: 'Question' });
    });
    expect(outcome).toEqual({ started: false, error: 'No AI model is available.' });
    expect(result.current.state.error).toEqual({
      message: 'No AI model is available.',
      code: 'Conflict',
      status: 409,
    });
    expect(result.current.isActive).toBe(false);
  });

  it('stops the stream when aborted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => {
        if (!url.endsWith('/messages')) return Promise.resolve(new Response('{}', { status: 404 }));
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(sse(started)));
            init.signal?.addEventListener('abort', () =>
              controller.error(new DOMException('Aborted', 'AbortError')),
            );
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      }),
    );
    const { result } = setup();
    let pending: Promise<unknown> | undefined;
    act(() => {
      pending = result.current.send(IDS.conversation, { content: 'Question' });
    });
    await waitFor(() => expect(result.current.state.phase).toBe('streaming'));
    await act(async () => {
      result.current.stop();
      await pending;
    });
    expect(result.current.state.phase).toBe('idle');
    expect(result.current.state.error).toBeNull();
  });
});
