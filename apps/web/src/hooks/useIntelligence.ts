import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UpdateIntelligenceSourceInput } from '@atlas365/shared-types';
import {
  intelligenceApi,
  notificationsApi,
  type IntelligenceItemListParams,
} from '../api/intelligence';
import { queryKeys } from './queryKeys';

export const NOTIFICATION_POLL_MS = 60_000;

export function useIntelligenceSummary() {
  return useQuery({ queryKey: queryKeys.intelligence.summary, queryFn: intelligenceApi.summary });
}

export function useIntelligenceItems(params: IntelligenceItemListParams) {
  return useQuery({
    queryKey: queryKeys.intelligence.items(params),
    queryFn: () => intelligenceApi.items(params),
    placeholderData: (previous) => previous,
  });
}

export function useIntelligenceItem(id: string) {
  return useQuery({
    queryKey: queryKeys.intelligence.item(id),
    queryFn: () => intelligenceApi.item(id),
  });
}

export function useGenerateAssessment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => intelligenceApi.assess(itemId),
    onSuccess: (_assessment, itemId) =>
      queryClient.invalidateQueries({ queryKey: queryKeys.intelligence.item(itemId) }),
  });
}

export function useIntelligenceSources() {
  return useQuery({ queryKey: queryKeys.intelligence.sources, queryFn: intelligenceApi.sources });
}

export function useUpdateIntelligenceSource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateIntelligenceSourceInput }) =>
      intelligenceApi.updateSource(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.intelligence.all }),
  });
}

export function useSyncIntelligenceSource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => intelligenceApi.syncSource(id),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.intelligence.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll }),
      ]),
  });
}

export function useNotifications(limit: number, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.notifications(limit),
    queryFn: () => notificationsApi.list(limit),
    enabled,
    refetchInterval: NOTIFICATION_POLL_MS,
  });
}

export function useMarkNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: notificationsApi.markRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll }),
  });
}
