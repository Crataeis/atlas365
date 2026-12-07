import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ComplianceFramework,
  CreateControlMappingInput,
  CreateFrameworkInput,
  UpdateFrameworkInput,
  UpdateFrameworkVersionInput,
} from '@atlas365/shared-types';
import {
  controlsApi,
  frameworkVersionsApi,
  frameworksApi,
  mappingsApi,
  type ControlListParams,
  type ImportVersionContent,
  type ImportVersionFields,
  type MappingListParams,
} from '../api/compliance';
import { POLL_INTERVAL_MS } from './useKnowledge';
import { queryKeys } from './queryKeys';

/**
 * Compliance changes also affect knowledge documents (framework content is indexed as
 * framework-owned knowledge sources), so both caches are refreshed.
 */
function useInvalidateCompliance() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.compliance.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.knowledge.all }),
    ]);
}

// --- Frameworks & versions -------------------------------------------------------------

export function useFrameworks() {
  return useQuery({
    queryKey: queryKeys.compliance.frameworks,
    queryFn: frameworksApi.list,
    refetchInterval: (query) =>
      query.state.data?.some(hasActiveIndexing) ? POLL_INTERVAL_MS : false,
  });
}

function hasActiveIndexing(framework: ComplianceFramework): boolean {
  return framework.versions.some(
    (v) => v.indexStatus === 'pending' || v.indexStatus === 'processing',
  );
}

export function useFramework(id: string) {
  return useQuery({
    queryKey: queryKeys.compliance.framework(id),
    queryFn: () => frameworksApi.get(id),
    refetchInterval: (query) =>
      query.state.data && hasActiveIndexing(query.state.data) ? POLL_INTERVAL_MS : false,
  });
}

export function useSaveFramework() {
  const invalidate = useInvalidateCompliance();
  return useMutation({
    mutationFn: (
      args: { id: string; input: UpdateFrameworkInput } | { id: null; input: CreateFrameworkInput },
    ) =>
      args.id
        ? frameworksApi.update(args.id, args.input)
        : frameworksApi.create(args.input as CreateFrameworkInput),
    onSuccess: invalidate,
  });
}

export function useDeleteFramework() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: frameworksApi.remove,
    onSuccess: (_data, id) => {
      // The deleted framework's own query is dropped rather than refetched (it would 404).
      const deleted = queryKeys.compliance.framework(id);
      queryClient.removeQueries({ queryKey: deleted, exact: true, type: 'inactive' });
      return Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.compliance.all,
          predicate: (q) => !(q.queryKey[1] === deleted[1] && q.queryKey[2] === id),
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.knowledge.all }),
      ]);
    },
  });
}

export function useImportFrameworkVersion() {
  const invalidate = useInvalidateCompliance();
  return useMutation({
    mutationFn: ({
      frameworkId,
      fields,
      content,
    }: {
      frameworkId: string;
      fields: ImportVersionFields;
      content: ImportVersionContent;
    }) => frameworksApi.importVersion(frameworkId, fields, content),
    onSuccess: invalidate,
  });
}

export function useUpdateFrameworkVersion() {
  const invalidate = useInvalidateCompliance();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateFrameworkVersionInput }) =>
      frameworkVersionsApi.update(id, input),
    onSuccess: invalidate,
  });
}

export function useDeleteFrameworkVersion() {
  const invalidate = useInvalidateCompliance();
  return useMutation({ mutationFn: frameworkVersionsApi.remove, onSuccess: invalidate });
}

// --- Controls -------------------------------------------------------------------------

export function useControls(params: ControlListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.compliance.controls(params),
    queryFn: () => controlsApi.list(params),
    placeholderData: (previous) => previous,
    enabled,
  });
}

export function useControl(id: string | null) {
  return useQuery({
    queryKey: queryKeys.compliance.control(id ?? ''),
    queryFn: () => controlsApi.get(id as string),
    enabled: !!id,
  });
}

// --- Mappings -------------------------------------------------------------------------

export function useControlMappings(params: MappingListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.compliance.mappings(params),
    queryFn: () => mappingsApi.list(params),
    placeholderData: (previous) => previous,
    enabled,
  });
}

export function useCreateMapping() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateControlMappingInput) => mappingsApi.create(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.compliance.mappingsAll }),
  });
}

export function useReviewMapping() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'approved' | 'rejected' }) =>
      mappingsApi.review(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.compliance.mappingsAll }),
  });
}

export function useDeleteMapping() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: mappingsApi.remove,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.compliance.mappingsAll }),
  });
}
