import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import type {
  CreateAiModelInput,
  CreateAiProviderInput,
  CreateAssistantProfileInput,
  CreateMcpServerInput,
  McpServer,
  UpdateAiModelInput,
  UpdateAiProviderInput,
  UpdateApplicationSettingsInput,
  UpdateAssistantProfileInput,
  UpdateMcpServerInput,
} from '@atlas365/shared-types';
import {
  aiModelsApi,
  aiProvidersApi,
  auditApi,
  mcpServersApi,
  profilesAdminApi,
  settingsApi,
} from '../api/admin';
import { queryKeys } from './queryKeys';

function useInvalidate() {
  const queryClient = useQueryClient();
  return (...keys: QueryKey[]) =>
    Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

// --- AI providers & models ---------------------------------------------------

export function useAiProviders() {
  return useQuery({ queryKey: queryKeys.admin.providers, queryFn: aiProvidersApi.list });
}

export function useSaveAiProvider() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (
      args:
        { id: string; input: UpdateAiProviderInput } | { id: null; input: CreateAiProviderInput },
    ) =>
      args.id
        ? aiProvidersApi.update(args.id, args.input)
        : aiProvidersApi.create(args.input as CreateAiProviderInput),
    onSuccess: () =>
      invalidate(
        queryKeys.admin.providers,
        queryKeys.admin.models,
        queryKeys.models,
        queryKeys.overview,
      ),
  });
}

export function useDeleteAiProvider() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => aiProvidersApi.remove(id),
    onSuccess: () =>
      invalidate(
        queryKeys.admin.providers,
        queryKeys.admin.models,
        queryKeys.models,
        queryKeys.overview,
      ),
  });
}

export function useTestAiProvider() {
  return useMutation({
    mutationFn: ({ id, modelId }: { id: string; modelId?: string }) =>
      aiProvidersApi.test(id, modelId),
  });
}

export function useAiModelsAdmin(enabled = true) {
  return useQuery({ queryKey: queryKeys.admin.models, queryFn: aiModelsApi.list, enabled });
}

export function useSaveAiModel() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (
      args: { id: string; input: UpdateAiModelInput } | { id: null; input: CreateAiModelInput },
    ) =>
      args.id
        ? aiModelsApi.update(args.id, args.input)
        : aiModelsApi.create(args.input as CreateAiModelInput),
    onSuccess: () => invalidate(queryKeys.admin.models, queryKeys.models, queryKeys.overview),
  });
}

export function useDeleteAiModel() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => aiModelsApi.remove(id),
    onSuccess: () => invalidate(queryKeys.admin.models, queryKeys.models, queryKeys.overview),
  });
}

export function useTestAiModel() {
  return useMutation({ mutationFn: (id: string) => aiModelsApi.test(id) });
}

// --- Assistant profiles --------------------------------------------------------

export function useProfilesAdmin() {
  return useQuery({ queryKey: queryKeys.admin.profiles, queryFn: profilesAdminApi.list });
}

export function useSaveProfile() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (
      args:
        | { id: string; input: UpdateAssistantProfileInput }
        | { id: null; input: CreateAssistantProfileInput },
    ) =>
      args.id
        ? profilesAdminApi.update(args.id, args.input)
        : profilesAdminApi.create(args.input as CreateAssistantProfileInput),
    onSuccess: () => invalidate(queryKeys.admin.profiles, queryKeys.profiles),
  });
}

export function useDeleteProfile() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => profilesAdminApi.remove(id),
    onSuccess: () => invalidate(queryKeys.admin.profiles, queryKeys.profiles),
  });
}

// --- MCP servers ---------------------------------------------------------------

export function useMcpServers() {
  return useQuery({ queryKey: queryKeys.admin.mcpServers, queryFn: mcpServersApi.list });
}

function useReplaceServerInCache() {
  const queryClient = useQueryClient();
  return (server: McpServer) =>
    queryClient.setQueryData<McpServer[]>(queryKeys.admin.mcpServers, (old) =>
      old ? old.map((s) => (s.id === server.id ? server : s)) : old,
    );
}

export function useSaveMcpServer() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (
      args: { id: string; input: UpdateMcpServerInput } | { id: null; input: CreateMcpServerInput },
    ) =>
      args.id
        ? mcpServersApi.update(args.id, args.input)
        : mcpServersApi.create(args.input as CreateMcpServerInput),
    onSuccess: () => invalidate(queryKeys.admin.mcpServers, queryKeys.overview),
  });
}

export function useDeleteMcpServer() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => mcpServersApi.remove(id),
    onSuccess: () => invalidate(queryKeys.admin.mcpServers, queryKeys.overview),
  });
}

export function useTestMcpServer() {
  const replace = useReplaceServerInCache();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => mcpServersApi.test(id),
    onSuccess: (response) => {
      replace(response.server);
      void invalidate(queryKeys.overview);
    },
  });
}

export function useSetMcpToolAllowed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      serverId,
      toolId,
      allowed,
    }: {
      serverId: string;
      toolId: string;
      allowed: boolean;
    }) => mcpServersApi.setToolAllowed(serverId, toolId, allowed),
    onSuccess: (tool) => {
      queryClient.setQueryData<McpServer[]>(queryKeys.admin.mcpServers, (old) =>
        old?.map((s) =>
          s.id === tool.serverId
            ? { ...s, tools: s.tools.map((t) => (t.id === tool.id ? tool : t)) }
            : s,
        ),
      );
    },
  });
}

// --- Application settings & audit ------------------------------------------------

export function useApplicationSettings() {
  return useQuery({ queryKey: queryKeys.admin.settings, queryFn: settingsApi.get });
}

export function useUpdateApplicationSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateApplicationSettingsInput) => settingsApi.update(input),
    onSuccess: (settings) => queryClient.setQueryData(queryKeys.admin.settings, settings),
  });
}

export function useAuditLogs(limit: number, offset: number, action: string) {
  return useQuery({
    queryKey: queryKeys.admin.audit(limit, offset, action),
    queryFn: () => auditApi.list({ limit, offset, action: action || undefined }),
    placeholderData: (previous) => previous,
  });
}
