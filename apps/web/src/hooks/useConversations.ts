import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Conversation,
  ConversationDetail,
  CreateConversationInput,
  UpdateConversationInput,
} from '@atlas365/shared-types';
import { assistantApi, conversationsApi } from '../api/conversations';
import { queryKeys } from './queryKeys';

export function useConversationList(limit = 50, offset = 0) {
  return useQuery({
    queryKey: queryKeys.conversationList(limit, offset),
    queryFn: () => conversationsApi.list({ limit, offset }),
  });
}

export function useConversation(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.conversation(id ?? ''),
    queryFn: () => conversationsApi.get(id as string),
    enabled: !!id,
  });
}

export function useCreateConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateConversationInput) => conversationsApi.create(input),
    onSuccess: (conversation) => {
      queryClient.setQueryData<ConversationDetail>(queryKeys.conversation(conversation.id), {
        ...conversation,
        messages: [],
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    },
  });
}

export function useUpdateConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateConversationInput }) =>
      conversationsApi.update(id, input),
    onSuccess: (conversation: Conversation) => {
      queryClient.setQueryData<ConversationDetail>(
        queryKeys.conversation(conversation.id),
        (old) => (old ? { ...old, ...conversation } : old),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    },
  });
}

export function useDeleteConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => conversationsApi.remove(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.conversation(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    },
  });
}

export function useAssistantProfiles() {
  return useQuery({
    queryKey: queryKeys.profiles,
    queryFn: assistantApi.profiles,
    staleTime: 60_000,
  });
}

export function useAssistantModels() {
  return useQuery({ queryKey: queryKeys.models, queryFn: assistantApi.models, staleTime: 60_000 });
}

export function useResearchRun(id: string | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.researchRun(id ?? ''),
    queryFn: () => assistantApi.researchRun(id as string),
    enabled: enabled && !!id,
    staleTime: Infinity,
  });
}
