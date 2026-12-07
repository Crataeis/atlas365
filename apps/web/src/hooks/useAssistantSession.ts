import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Attachment } from '@atlas365/shared-types';
import { conversationsApi } from '../api/conversations';
import { errorMessage } from '../api/errors';
import { buildDisplayItems } from './displayItems';
import { useChatStream, type StreamOutcome } from './useChatStream';
import {
  useAssistantModels,
  useAssistantProfiles,
  useConversation,
  useCreateConversation,
  useUpdateConversation,
} from './useConversations';

/**
 * State and actions of the AI Assistant page: the selected conversation, mode/model selection,
 * lazy conversation creation, attachment upload and the chat stream.
 */
export function useAssistantSession(conversationId: string | undefined) {
  const navigate = useNavigate();
  const conversation = useConversation(conversationId);
  const profiles = useAssistantProfiles();
  const models = useAssistantModels();
  const chat = useChatStream();
  const { send: streamSend, regenerate: streamRegenerate } = chat;
  const create = useCreateConversation();
  const update = useUpdateConversation();
  const [draft, setDraft] = useState<{ profileKey: string | null; modelId: string | null }>({
    profileKey: null,
    modelId: null,
  });
  const [actionError, setActionError] = useState<unknown>(null);
  const [scrollKey, setScrollKey] = useState(0);
  /** Changes when the user switches to another conversation: resets the composer draft and uploads. */
  const [composerKey, setComposerKey] = useState(0);
  /** Conversation created by this page for the current draft (navigating to it keeps the draft). */
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [previousId, setPreviousId] = useState(conversationId);
  const pendingCreate = useRef<{ key: number; promise: Promise<string> } | null>(null);

  // Adjust state while rendering when the route changes (https://react.dev/learn/you-might-not-need-an-effect).
  if (previousId !== conversationId) {
    setPreviousId(conversationId);
    setActionError(null);
    if (!conversationId || conversationId !== createdId) {
      setCreatedId(null);
      setComposerKey((k) => k + 1);
    }
  }

  const profileKey = conversationId ? (conversation.data?.profileKey ?? null) : draft.profileKey;
  const modelId = conversationId ? (conversation.data?.modelId ?? null) : draft.modelId;

  /** Returns the current conversation id, creating the conversation first for a new chat. */
  const ensureConversation = useCallback(async (): Promise<string> => {
    if (conversationId) return conversationId;
    // Concurrent callers (e.g. two attachments) share one creation per draft.
    if (pendingCreate.current?.key !== composerKey) {
      const promise = create
        .mutateAsync({
          ...(draft.profileKey ? { profileKey: draft.profileKey } : {}),
          ...(draft.modelId ? { modelId: draft.modelId } : {}),
        })
        .then((created) => {
          setCreatedId(created.id);
          void navigate(`/assistant/${created.id}`, { replace: true });
          return created.id;
        })
        .catch((error: unknown) => {
          pendingCreate.current = null;
          throw error;
        });
      pendingCreate.current = { key: composerKey, promise };
    }
    return pendingCreate.current.promise;
  }, [composerKey, conversationId, create, draft, navigate]);

  const send = useCallback(
    async (content: string, attachments: Attachment[]): Promise<StreamOutcome> => {
      setActionError(null);
      let id: string;
      try {
        id = await ensureConversation();
      } catch (error) {
        setActionError(error);
        return { started: false, error: errorMessage(error) };
      }
      setScrollKey((k) => k + 1);
      // Mode and model are properties of the conversation (set on create, changed with PATCH).
      return streamSend(
        id,
        {
          content,
          ...(attachments.length > 0 ? { attachmentIds: attachments.map((a) => a.id) } : {}),
        },
        attachments,
      );
    },
    [streamSend, ensureConversation],
  );

  const uploadAttachment = useCallback(
    async (file: File) => conversationsApi.uploadAttachment(await ensureConversation(), file),
    [ensureConversation],
  );

  const regenerate = useCallback(
    (assistantMessageId: string) => {
      if (!conversationId) return;
      setActionError(null);
      setScrollKey((k) => k + 1);
      void streamRegenerate(conversationId, assistantMessageId);
    },
    [streamRegenerate, conversationId],
  );

  const changeProfile = useCallback(
    (key: string) => {
      if (!conversationId) return setDraft((d) => ({ ...d, profileKey: key }));
      setActionError(null);
      update.mutate(
        { id: conversationId, input: { profileKey: key } },
        { onError: setActionError },
      );
    },
    [conversationId, update],
  );

  const changeModel = useCallback(
    (id: string | null) => {
      if (!conversationId) return setDraft((d) => ({ ...d, modelId: id }));
      setActionError(null);
      update.mutate({ id: conversationId, input: { modelId: id } }, { onError: setActionError });
    },
    [conversationId, update],
  );

  const items = buildDisplayItems(conversation.data?.messages ?? [], chat.state, conversationId);
  const noModels = models.isSuccess && models.data.length === 0;

  return {
    conversation,
    profiles,
    models,
    chat,
    items,
    profileKey,
    modelId,
    noModels,
    scrollKey,
    composerKey,
    actionError,
    dismissActionError: () => setActionError(null),
    send,
    regenerate,
    uploadAttachment,
    changeProfile,
    changeModel,
    selectorsBusy: update.isPending || create.isPending,
  };
}
