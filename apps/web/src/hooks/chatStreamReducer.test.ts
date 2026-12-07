import { describe, expect, it } from 'vitest';
import type { StreamEvent } from '@atlas365/shared-types';
import { IDS, activity, citation, message } from '../test/fixtures';
import {
  chatStreamReducer,
  initialChatStreamState,
  mergeMessages,
  type ChatStreamAction,
  type ChatStreamState,
} from './chatStreamReducer';
import { buildDisplayItems } from './displayItems';

const userMessage = message({
  id: IDS.user,
  role: 'user',
  content: 'Question',
  researchRunId: null,
});

function run(
  events: StreamEvent[],
  start: Partial<Extract<ChatStreamAction, { type: 'start' }>> = {},
): ChatStreamState {
  const actions: ChatStreamAction[] = [
    {
      type: 'start',
      kind: 'send',
      conversationId: IDS.conversation,
      pendingContent: 'Question',
      ...start,
    },
    ...events.map((event) => ({ type: 'event' as const, event })),
  ];
  return actions.reduce(chatStreamReducer, initialChatStreamState);
}

const started: StreamEvent = {
  type: 'run.started',
  runId: IDS.run,
  conversationId: IDS.conversation,
  userMessage,
  assistantMessageId: IDS.assistant,
};

describe('chatStreamReducer', () => {
  it('starts in the connecting phase with the pending message', () => {
    const state = run([]);
    expect(state.phase).toBe('connecting');
    expect(state.pendingContent).toBe('Question');
  });

  it('records run.started', () => {
    const state = run([started]);
    expect(state.phase).toBe('streaming');
    expect(state.userMessage?.id).toBe(IDS.user);
    expect(state.assistantMessageId).toBe(IDS.assistant);
  });

  it('upserts activities by id, preserving order', () => {
    const state = run([
      started,
      {
        type: 'activity',
        activity: activity({ id: 'a', label: 'Classifying', status: 'running' }),
      },
      { type: 'activity', activity: activity({ id: 'b', label: 'Searching', status: 'running' }) },
      {
        type: 'activity',
        activity: activity({
          id: 'a',
          label: 'Classifying',
          status: 'completed',
          detail: 'how-to',
        }),
      },
    ]);
    expect(state.activities.map((a) => [a.id, a.status])).toEqual([
      ['a', 'completed'],
      ['b', 'running'],
    ]);
    expect(state.activities[0]?.detail).toBe('how-to');
  });

  it('appends deltas and stores evidence', () => {
    const state = run([
      started,
      { type: 'evidence', citations: [citation({ cited: false })] },
      { type: 'delta', text: 'Hello ' },
      { type: 'delta', text: 'world [1]' },
    ]);
    expect(state.content).toBe('Hello world [1]');
    expect(state.citations).toHaveLength(1);
  });

  it('replaces the streamed text with the persisted content on completion', () => {
    const final = message({ content: 'Hello world.', citations: [citation({ cited: true })] });
    const state = run([
      started,
      { type: 'delta', text: 'Hello world [7] see http://unverified.example' },
      { type: 'completed', message: final },
    ]);
    expect(state.phase).toBe('completed');
    expect(state.content).toBe('Hello world.');
    expect(state.finalMessage).toBe(final);
    expect(state.citations[0]?.cited).toBe(true);
  });

  it('handles error events with and without a persisted message', () => {
    const withMessage = run([
      started,
      { type: 'delta', text: 'Partial' },
      {
        type: 'error',
        message: 'Provider failed',
        code: 'provider_error',
        assistantMessage: message({ status: 'error', content: 'Partial' }),
      },
    ]);
    expect(withMessage.phase).toBe('failed');
    expect(withMessage.error).toEqual({
      message: 'Provider failed',
      code: 'provider_error',
      status: null,
    });
    expect(withMessage.finalMessage?.status).toBe('error');

    const without = run([
      started,
      { type: 'error', message: 'Boom', code: 'x', assistantMessage: null },
    ]);
    expect(without.finalMessage).toBeNull();
  });

  it('ignores events after the user stopped the stream', () => {
    const stopped = chatStreamReducer(run([started]), { type: 'stopped' });
    expect(
      chatStreamReducer(stopped, { type: 'event', event: { type: 'delta', text: 'late' } }).content,
    ).toBe('');
  });

  it('keeps the error on reset only when asked', () => {
    const failed = chatStreamReducer(run([]), {
      type: 'failed',
      error: { message: 'Conflict', code: 'Conflict', status: 409 },
    });
    expect(chatStreamReducer(failed, { type: 'reset', keepError: true })).toMatchObject({
      phase: 'idle',
      error: { status: 409 },
    });
    expect(chatStreamReducer(failed, { type: 'reset' }).error).toBeNull();
  });
});

describe('mergeMessages', () => {
  it('removes superseded messages and upserts new ones', () => {
    const old = message({ id: IDS.oldAssistant });
    const result = mergeMessages(
      [userMessage, old],
      [userMessage, message({ id: IDS.assistant })],
      [IDS.oldAssistant],
    );
    expect(result.map((m) => m.id)).toEqual([IDS.user, IDS.assistant]);
  });
});

describe('buildDisplayItems', () => {
  it('shows the pending user message and streaming answer before run.started', () => {
    const items = buildDisplayItems([], run([]), IDS.conversation);
    expect(items.map((i) => i.kind)).toEqual(['pending-user', 'streaming']);
  });

  it('hides the superseded answer while regenerating', () => {
    const persisted = [userMessage, message({ id: IDS.oldAssistant })];
    const state = run([{ ...started }], {
      kind: 'regenerate',
      pendingContent: undefined,
      supersededMessageId: IDS.oldAssistant,
    });
    const items = buildDisplayItems(persisted, state, IDS.conversation);
    expect(items.map((i) => i.key)).toEqual([IDS.user, IDS.assistant]);
    expect(items[1]?.kind).toBe('streaming');
  });

  it('does not overlay a stream of another conversation', () => {
    const items = buildDisplayItems([], run([started]), 'other');
    expect(items).toEqual([]);
  });
});
