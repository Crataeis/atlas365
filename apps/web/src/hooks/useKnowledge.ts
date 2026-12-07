import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateKnowledgeDomainInput,
  CreateKnowledgeSourceInput,
  DocumentStatus,
  IngestionRun,
  KnowledgeSearchInput,
  UpdateKnowledgeDomainInput,
  UpdateKnowledgeSourceInput,
  UploadDocumentFields,
} from '@atlas365/shared-types';
import {
  ingestionRunsApi,
  knowledgeDocumentsApi,
  knowledgeDomainsApi,
  knowledgeSearchApi,
  knowledgeSourcesApi,
  type DocumentListParams,
  type IngestionRunListParams,
} from '../api/knowledge';
import { queryKeys } from './queryKeys';

/** Interval used while background ingestion work is in progress. */
export const POLL_INTERVAL_MS = 3000;

const ACTIVE_DOCUMENT_STATUSES: readonly string[] = [
  'pending',
  'processing',
] satisfies DocumentStatus[];
const ACTIVE_RUN_STATUSES: readonly string[] = [
  'queued',
  'running',
] satisfies IngestionRun['status'][];

export function isDocumentActive(status: string): boolean {
  return ACTIVE_DOCUMENT_STATUSES.includes(status);
}

export function isRunActive(status: string): boolean {
  return ACTIVE_RUN_STATUSES.includes(status);
}

/** Knowledge mutations affect documents, sources (counts) and ingestion runs: refresh them all. */
function useInvalidateKnowledge() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.knowledge.all });
}

// --- Sources -------------------------------------------------------------------------

export function useKnowledgeSources() {
  return useQuery({ queryKey: queryKeys.knowledge.sources, queryFn: knowledgeSourcesApi.list });
}

export function useSaveKnowledgeSource() {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (
      args:
        | { id: string; input: UpdateKnowledgeSourceInput }
        | { id: null; input: CreateKnowledgeSourceInput },
    ) =>
      args.id
        ? knowledgeSourcesApi.update(args.id, args.input)
        : knowledgeSourcesApi.create(args.input as CreateKnowledgeSourceInput),
    onSuccess: invalidate,
  });
}

export function useDeleteKnowledgeSource() {
  const invalidate = useInvalidateKnowledge();
  return useMutation({ mutationFn: knowledgeSourcesApi.remove, onSuccess: invalidate });
}

export function useSyncKnowledgeSource() {
  const invalidate = useInvalidateKnowledge();
  return useMutation({ mutationFn: knowledgeSourcesApi.sync, onSuccess: invalidate });
}

// --- Documents -----------------------------------------------------------------------

export function useKnowledgeDocuments(params: DocumentListParams) {
  return useQuery({
    queryKey: queryKeys.knowledge.documents(params),
    queryFn: () => knowledgeDocumentsApi.list(params),
    placeholderData: (previous) => previous,
    refetchInterval: (query) =>
      query.state.data?.items.some((d) => isDocumentActive(d.status)) ? POLL_INTERVAL_MS : false,
  });
}

export function useKnowledgeDocument(id: string) {
  return useQuery({
    queryKey: queryKeys.knowledge.document(id),
    queryFn: () => knowledgeDocumentsApi.get(id),
    refetchInterval: (query) => {
      const doc = query.state.data;
      return doc &&
        (isDocumentActive(doc.status) || doc.versions.some((v) => isDocumentActive(v.status)))
        ? POLL_INTERVAL_MS
        : false;
    },
  });
}

export function useDocumentChunks(id: string, limit: number, offset: number, enabled = true) {
  return useQuery({
    queryKey: queryKeys.knowledge.chunks(id, limit, offset),
    queryFn: () => knowledgeDocumentsApi.chunks(id, { limit, offset }),
    placeholderData: (previous) => previous,
    enabled,
  });
}

export function useUploadDocument() {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: ({ file, fields }: { file: File; fields: UploadDocumentFields }) =>
      knowledgeDocumentsApi.upload(file, fields),
    onSuccess: invalidate,
  });
}

export function useReindexDocument() {
  const invalidate = useInvalidateKnowledge();
  return useMutation({ mutationFn: knowledgeDocumentsApi.reindex, onSuccess: invalidate });
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: knowledgeDocumentsApi.remove,
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.knowledge.document(id) });
      return queryClient.invalidateQueries({ queryKey: queryKeys.knowledge.all });
    },
  });
}

export function useDownloadOriginal() {
  return useMutation({
    mutationFn: ({ documentId, versionId }: { documentId: string; versionId: string }) =>
      knowledgeDocumentsApi.downloadOriginal(documentId, versionId),
  });
}

export function useKnowledgeSearch() {
  return useMutation({
    mutationFn: (input: KnowledgeSearchInput) => knowledgeSearchApi.search(input),
  });
}

// --- Ingestion runs ------------------------------------------------------------------

export function useIngestionRuns(params: IngestionRunListParams) {
  return useQuery({
    queryKey: queryKeys.knowledge.ingestionRuns(params),
    queryFn: () => ingestionRunsApi.list(params),
    placeholderData: (previous) => previous,
    refetchInterval: (query) =>
      query.state.data?.items.some((r) => isRunActive(r.status)) ? POLL_INTERVAL_MS : false,
  });
}

// --- Domains -------------------------------------------------------------------------

export function useKnowledgeDomains() {
  return useQuery({ queryKey: queryKeys.knowledge.domains, queryFn: knowledgeDomainsApi.list });
}

export function useSaveKnowledgeDomain() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      args:
        | { id: string; input: UpdateKnowledgeDomainInput }
        | { id: null; input: CreateKnowledgeDomainInput },
    ) =>
      args.id
        ? knowledgeDomainsApi.update(args.id, args.input)
        : knowledgeDomainsApi.create(args.input as CreateKnowledgeDomainInput),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.knowledge.domains }),
  });
}
