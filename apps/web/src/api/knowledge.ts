import type {
  CreateKnowledgeDomainInput,
  CreateKnowledgeSourceInput,
  DocumentChunk,
  DocumentDetail,
  DocumentStatus,
  IngestionRun,
  KnowledgeDocument,
  KnowledgeDomain,
  KnowledgeSearchInput,
  KnowledgeSearchResult,
  KnowledgeSource,
  Paged,
  SyncResult,
  UpdateKnowledgeDomainInput,
  UpdateKnowledgeSourceInput,
  UploadDocumentFields,
  UploadDocumentResult,
} from '@atlas365/shared-types';
import { apiFetch, apiJson, queryString } from './http';

const enc = encodeURIComponent;

export interface DocumentListParams {
  limit: number;
  offset: number;
  sourceId?: string;
  status?: DocumentStatus;
  search?: string;
}

export interface IngestionRunListParams {
  limit: number;
  offset: number;
  sourceId?: string;
  status?: IngestionRun['status'];
}

/** A downloaded file. */
export interface DownloadedFile {
  blob: Blob;
  /** File name from the Content-Disposition header, when the API provides one. */
  fileName: string | null;
}

/** Extracts the file name from a Content-Disposition header (RFC 6266, incl. `filename*`). */
export function fileNameFromContentDisposition(header: string | null): string | null {
  if (!header) return null;
  const extended = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (extended?.[1]) {
    try {
      return decodeURIComponent(extended[1].trim().replace(/^"|"$/g, ''));
    } catch {
      // fall through to the plain file name
    }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/.exec(header);
  const name = plain?.[2] ?? plain?.[1];
  return name ? name.trim() : null;
}

export const knowledgeSourcesApi = {
  list: () => apiJson<KnowledgeSource[]>('/knowledge/sources'),
  create: (input: CreateKnowledgeSourceInput) =>
    apiJson<KnowledgeSource>('/knowledge/sources', { method: 'POST', body: input }),
  update: (id: string, input: UpdateKnowledgeSourceInput) =>
    apiJson<KnowledgeSource>(`/knowledge/sources/${enc(id)}`, { method: 'PATCH', body: input }),
  remove: (id: string) => apiJson<void>(`/knowledge/sources/${enc(id)}`, { method: 'DELETE' }),
  sync: (id: string) =>
    apiJson<SyncResult>(`/knowledge/sources/${enc(id)}/sync`, { method: 'POST', body: {} }),
};

export const knowledgeDocumentsApi = {
  list: (params: DocumentListParams) =>
    apiJson<Paged<KnowledgeDocument>>(`/knowledge/documents${queryString({ ...params })}`),
  get: (id: string) => apiJson<DocumentDetail>(`/knowledge/documents/${enc(id)}`),
  chunks: (id: string, params: { limit: number; offset: number }) =>
    apiJson<Paged<DocumentChunk>>(`/knowledge/documents/${enc(id)}/chunks${queryString(params)}`),
  upload: (file: File, fields: UploadDocumentFields) => {
    const form = new FormData();
    form.append('file', file, file.name);
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined && value !== null && value !== '') form.append(key, String(value));
    }
    return apiJson<UploadDocumentResult>('/knowledge/documents', { method: 'POST', body: form });
  },
  reindex: (id: string) =>
    apiJson<IngestionRun>(`/knowledge/documents/${enc(id)}/reindex`, { method: 'POST', body: {} }),
  remove: (id: string) => apiJson<void>(`/knowledge/documents/${enc(id)}`, { method: 'DELETE' }),
  /** Downloads an original file with the bearer token (a plain link cannot carry it). */
  downloadOriginal: async (id: string, versionId: string): Promise<DownloadedFile> => {
    const response = await apiFetch(
      `/knowledge/documents/${enc(id)}/versions/${enc(versionId)}/original`,
      { headers: { Accept: '*/*' } },
    );
    return {
      blob: await response.blob(),
      fileName: fileNameFromContentDisposition(response.headers.get('Content-Disposition')),
    };
  },
};

export const ingestionRunsApi = {
  list: (params: IngestionRunListParams) =>
    apiJson<Paged<IngestionRun>>(`/knowledge/ingestion-runs${queryString({ ...params })}`),
};

export const knowledgeSearchApi = {
  search: (input: KnowledgeSearchInput) =>
    apiJson<KnowledgeSearchResult>('/knowledge/search', { method: 'POST', body: input }),
};

export const knowledgeDomainsApi = {
  list: () => apiJson<KnowledgeDomain[]>('/knowledge/domains'),
  create: (input: CreateKnowledgeDomainInput) =>
    apiJson<KnowledgeDomain>('/knowledge/domains', { method: 'POST', body: input }),
  update: (id: string, input: UpdateKnowledgeDomainInput) =>
    apiJson<KnowledgeDomain>(`/knowledge/domains/${enc(id)}`, { method: 'PATCH', body: input }),
};
