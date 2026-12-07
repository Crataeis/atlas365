import type {
  Attachment,
  Citation,
  Classification,
  Message,
  ResearchActivity,
  StreamEvent,
} from '@atlas365/shared-types';

/**
 * - `connecting`: request sent, waiting for `run.started`
 * - `streaming`: run in progress
 * - `completed`: final message received (being merged into the conversation cache)
 * - `stopped`: aborted by the user (waiting for the persisted partial answer to be refetched)
 * - `failed`: HTTP error, stream error event or broken stream
 */
export type StreamPhase = 'idle' | 'connecting' | 'streaming' | 'completed' | 'stopped' | 'failed';

export interface StreamError {
  message: string;
  code: string | null;
  status: number | null;
}

export interface ChatStreamState {
  phase: StreamPhase;
  kind: 'send' | 'regenerate' | null;
  conversationId: string | null;
  /** Text of the message being sent, shown until the persisted user message arrives. */
  pendingContent: string | null;
  pendingAttachments: Attachment[];
  /** Assistant message replaced by a regeneration (hidden while streaming). */
  supersededMessageId: string | null;
  runId: string | null;
  userMessage: Message | null;
  assistantMessageId: string | null;
  classification: Classification | null;
  activities: ResearchActivity[];
  citations: Citation[];
  content: string;
  finalMessage: Message | null;
  error: StreamError | null;
}

export type ChatStreamAction =
  | {
      type: 'start';
      kind: 'send' | 'regenerate';
      conversationId: string;
      pendingContent?: string;
      pendingAttachments?: Attachment[];
      supersededMessageId?: string;
    }
  | { type: 'event'; event: StreamEvent }
  | { type: 'failed'; error: StreamError }
  | { type: 'stopped' }
  | { type: 'dismissError' }
  | { type: 'reset'; keepError?: boolean };

export const initialChatStreamState: ChatStreamState = {
  phase: 'idle',
  kind: null,
  conversationId: null,
  pendingContent: null,
  pendingAttachments: [],
  supersededMessageId: null,
  runId: null,
  userMessage: null,
  assistantMessageId: null,
  classification: null,
  activities: [],
  citations: [],
  content: '',
  finalMessage: null,
  error: null,
};

/** Inserts or replaces an activity by id, preserving the original order. */
export function upsertActivity(
  list: readonly ResearchActivity[],
  activity: ResearchActivity,
): ResearchActivity[] {
  const index = list.findIndex((a) => a.id === activity.id);
  if (index === -1) return [...list, activity];
  const next = list.slice();
  next[index] = activity;
  return next;
}

export function applyStreamEvent(state: ChatStreamState, event: StreamEvent): ChatStreamState {
  switch (event.type) {
    case 'run.started':
      return {
        ...state,
        phase: 'streaming',
        runId: event.runId,
        conversationId: event.conversationId,
        userMessage: event.userMessage,
        assistantMessageId: event.assistantMessageId,
      };
    case 'classification':
      return { ...state, classification: event.classification };
    case 'activity':
      return { ...state, activities: upsertActivity(state.activities, event.activity) };
    case 'evidence':
      return { ...state, citations: event.citations };
    case 'delta':
      return { ...state, phase: 'streaming', content: state.content + event.text };
    case 'completed':
      // The persisted content replaces the streamed text: invalid citations and links are
      // stripped server-side after generation.
      return {
        ...state,
        phase: 'completed',
        finalMessage: event.message,
        assistantMessageId: event.message.id,
        content: event.message.content,
        citations: event.message.citations,
      };
    case 'error':
      return {
        ...state,
        phase: 'failed',
        error: { message: event.message, code: event.code, status: null },
        finalMessage: event.assistantMessage,
        content: event.assistantMessage?.content ?? state.content,
        citations: event.assistantMessage?.citations ?? state.citations,
      };
    default:
      return state;
  }
}

export function chatStreamReducer(
  state: ChatStreamState,
  action: ChatStreamAction,
): ChatStreamState {
  switch (action.type) {
    case 'start':
      return {
        ...initialChatStreamState,
        phase: 'connecting',
        kind: action.kind,
        conversationId: action.conversationId,
        pendingContent: action.pendingContent ?? null,
        pendingAttachments: action.pendingAttachments ?? [],
        supersededMessageId: action.supersededMessageId ?? null,
      };
    case 'event':
      if (state.phase === 'idle' || state.phase === 'stopped') return state;
      return applyStreamEvent(state, action.event);
    case 'failed':
      return { ...state, phase: 'failed', error: action.error };
    case 'stopped':
      return { ...state, phase: 'stopped' };
    case 'dismissError':
      return { ...state, error: null };
    case 'reset':
      return action.keepError && state.error
        ? { ...initialChatStreamState, error: state.error }
        : initialChatStreamState;
    default:
      return state;
  }
}

export function isStreamActive(phase: StreamPhase): boolean {
  return phase === 'connecting' || phase === 'streaming';
}

/** Replaces superseded / duplicated messages and appends persisted stream results to a message list. */
export function mergeMessages(
  messages: readonly Message[],
  upserts: readonly (Message | null | undefined)[],
  removeIds: readonly (string | null | undefined)[] = [],
): Message[] {
  const remove = new Set(removeIds.filter((id): id is string => !!id));
  const next = messages.filter((m) => !remove.has(m.id));
  for (const message of upserts) {
    if (!message) continue;
    const index = next.findIndex((m) => m.id === message.id);
    if (index === -1) next.push(message);
    else next[index] = message;
  }
  return next;
}
