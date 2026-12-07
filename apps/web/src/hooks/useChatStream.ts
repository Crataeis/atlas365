import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  Attachment,
  ConversationDetail,
  Message,
  ResearchActivity,
  SendMessageInput,
  StreamEvent,
} from '@atlas365/shared-types';
import { conversationsApi } from '../api/conversations';
import { ApiError, errorMessage, isAbortError } from '../api/errors';
import {
  chatStreamReducer,
  initialChatStreamState,
  isStreamActive,
  mergeMessages,
  upsertActivity,
  type ChatStreamState,
} from './chatStreamReducer';
import { queryKeys } from './queryKeys';

export interface StreamOutcome {
  /** True once the server accepted the request (`run.started` received). */
  started: boolean;
  /** Error message when the run failed. */
  error: string | null;
}

interface RunTracking {
  userMessage: Message | null;
  assistantMessageId: string | null;
  finalMessage: Message | null;
  activities: ResearchActivity[];
  terminal: boolean;
}

export interface ChatStream {
  state: ChatStreamState;
  /** Activities captured live per assistant message id, shown after the stream finished. */
  liveActivities: Readonly<Record<string, ResearchActivity[]>>;
  isActive: boolean;
  send: (
    conversationId: string,
    input: SendMessageInput,
    attachments?: Attachment[],
  ) => Promise<StreamOutcome>;
  regenerate: (conversationId: string, assistantMessageId: string) => Promise<StreamOutcome>;
  stop: () => void;
  dismissError: () => void;
}

/** Runs chat SSE streams and merges their persisted results into the TanStack Query cache. */
export function useChatStream(): ChatStream {
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(chatStreamReducer, initialChatStreamState);
  const [liveActivities, setLiveActivities] = useState<Record<string, ResearchActivity[]>>({});
  const controllerRef = useRef<AbortController | null>(null);

  // Abort a running stream when the page unmounts; the server persists the partial answer.
  useEffect(() => () => controllerRef.current?.abort(), []);

  const run = useCallback(
    async (
      conversationId: string,
      start: Parameters<typeof dispatch>[0] & { type: 'start' },
      execute: (signal: AbortSignal, onEvent: (event: StreamEvent) => void) => Promise<void>,
    ): Promise<StreamOutcome> => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const track: RunTracking = {
        userMessage: null,
        assistantMessageId: null,
        finalMessage: null,
        activities: [],
        terminal: false,
      };
      dispatch(start);
      let outcome: StreamOutcome = { started: false, error: null };

      const onEvent = (event: StreamEvent) => {
        if (controller.signal.aborted) return;
        switch (event.type) {
          case 'run.started':
            track.userMessage = event.userMessage;
            track.assistantMessageId = event.assistantMessageId;
            outcome = { ...outcome, started: true };
            break;
          case 'activity':
            track.activities = upsertActivity(track.activities, event.activity);
            break;
          case 'completed':
            track.finalMessage = event.message;
            track.terminal = true;
            break;
          case 'error':
            track.finalMessage = event.assistantMessage;
            track.terminal = true;
            outcome = { ...outcome, error: event.message };
            break;
          default:
            break;
        }
        dispatch({ type: 'event', event });
      };

      let aborted = false;
      try {
        await execute(controller.signal, onEvent);
        if (!track.terminal) {
          const message = 'The response stream ended unexpectedly. The answer may be incomplete.';
          outcome = { ...outcome, error: message };
          dispatch({
            type: 'failed',
            error: { message, code: 'stream_interrupted', status: null },
          });
        }
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted) {
          aborted = true;
          dispatch({ type: 'stopped' });
        } else {
          const message = errorMessage(error);
          outcome = { ...outcome, error: message };
          dispatch({
            type: 'failed',
            error: {
              message,
              code: error instanceof ApiError ? error.error : null,
              status: error instanceof ApiError ? error.status : null,
            },
          });
        }
      }

      // Keep the activities that were shown live, so the finished message can show them without a refetch.
      const activityMessageId = track.finalMessage?.id ?? track.assistantMessageId;
      if (activityMessageId && track.activities.length > 0) {
        setLiveActivities((prev) => ({ ...prev, [activityMessageId]: track.activities }));
      }
      if (track.finalMessage || track.userMessage) {
        queryClient.setQueryData<ConversationDetail>(
          queryKeys.conversation(conversationId),
          (old) =>
            old
              ? {
                  ...old,
                  messages: mergeMessages(
                    old.messages,
                    [track.userMessage, track.finalMessage],
                    start.supersededMessageId && track.finalMessage
                      ? [start.supersededMessageId]
                      : [],
                  ),
                }
              : old,
        );
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.conversation(conversationId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.conversations }),
      ]);
      // After a stop, the server notices the disconnect and stores the partial answer shortly
      // afterwards. Refetch briefly until the message is no longer marked as streaming.
      if (aborted && track.assistantMessageId) {
        for (let attempt = 0; attempt < 10; attempt++) {
          const data = queryClient.getQueryData<ConversationDetail>(
            queryKeys.conversation(conversationId),
          );
          const message = data?.messages.find((m) => m.id === track.assistantMessageId);
          if (message && message.status !== 'streaming') break;
          await new Promise((resolve) => setTimeout(resolve, 300));
          await queryClient.refetchQueries({ queryKey: queryKeys.conversation(conversationId) });
        }
      }
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        // A persisted assistant message shows its own error state; otherwise keep the error visible.
        dispatch({ type: 'reset', keepError: !aborted && !track.finalMessage });
      }
      return outcome;
    },
    [queryClient],
  );

  const send = useCallback(
    (conversationId: string, input: SendMessageInput, attachments: Attachment[] = []) =>
      run(
        conversationId,
        {
          type: 'start',
          kind: 'send',
          conversationId,
          pendingContent: input.content,
          pendingAttachments: attachments,
        },
        (signal, onEvent) =>
          conversationsApi.sendMessage(conversationId, input, { signal, onEvent }),
      ),
    [run],
  );

  const regenerate = useCallback(
    (conversationId: string, assistantMessageId: string) =>
      run(
        conversationId,
        {
          type: 'start',
          kind: 'regenerate',
          conversationId,
          supersededMessageId: assistantMessageId,
        },
        (signal, onEvent) =>
          conversationsApi.regenerate(conversationId, assistantMessageId, { signal, onEvent }),
      ),
    [run],
  );

  const stop = useCallback(() => controllerRef.current?.abort(), []);
  const dismissError = useCallback(() => dispatch({ type: 'dismissError' }), []);

  return {
    state,
    liveActivities,
    isActive: isStreamActive(state.phase),
    send,
    regenerate,
    stop,
    dismissError,
  };
}
