import type {
  ComplianceControl,
  ComplianceFramework,
  ControlMapping,
  CreateControlMappingInput,
  CreateFrameworkInput,
  FrameworkVersion,
  ImportFrameworkVersionInput,
  ImportFrameworkVersionResult,
  MappingOrigin,
  Paged,
  UpdateFrameworkInput,
  UpdateFrameworkVersionInput,
} from '@atlas365/shared-types';
import { apiJson, queryString } from './http';

const enc = encodeURIComponent;

export interface ControlListParams {
  limit: number;
  offset: number;
  frameworkVersionId?: string;
  frameworkKey?: string;
  search?: string;
}

export interface MappingListParams {
  limit: number;
  offset: number;
  controlId?: string;
  origin?: MappingOrigin;
  status?: ControlMapping['status'];
}

/** Fields of a framework version import, without the content itself. */
export type ImportVersionFields = Omit<ImportFrameworkVersionInput, 'sourceUrl'>;

/** Content of a framework version import: an uploaded file or an official https URL. */
export type ImportVersionContent = { file: File } | { sourceUrl: string };

export const frameworksApi = {
  list: () => apiJson<ComplianceFramework[]>('/compliance/frameworks'),
  get: (id: string) => apiJson<ComplianceFramework>(`/compliance/frameworks/${enc(id)}`),
  create: (input: CreateFrameworkInput) =>
    apiJson<ComplianceFramework>('/compliance/frameworks', { method: 'POST', body: input }),
  update: (id: string, input: UpdateFrameworkInput) =>
    apiJson<ComplianceFramework>(`/compliance/frameworks/${enc(id)}`, {
      method: 'PATCH',
      body: input,
    }),
  remove: (id: string) => apiJson<void>(`/compliance/frameworks/${enc(id)}`, { method: 'DELETE' }),
  importVersion: (
    frameworkId: string,
    fields: ImportVersionFields,
    content: ImportVersionContent,
  ) => {
    const path = `/compliance/frameworks/${enc(frameworkId)}/versions`;
    if ('sourceUrl' in content) {
      return apiJson<ImportFrameworkVersionResult>(path, {
        method: 'POST',
        body: { ...fields, sourceUrl: content.sourceUrl },
      });
    }
    const form = new FormData();
    form.append('file', content.file, content.file.name);
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined && value !== null && value !== '') form.append(key, String(value));
    }
    return apiJson<ImportFrameworkVersionResult>(path, { method: 'POST', body: form });
  },
};

export const frameworkVersionsApi = {
  update: (id: string, input: UpdateFrameworkVersionInput) =>
    apiJson<FrameworkVersion>(`/compliance/versions/${enc(id)}`, { method: 'PATCH', body: input }),
  remove: (id: string) => apiJson<void>(`/compliance/versions/${enc(id)}`, { method: 'DELETE' }),
};

export const controlsApi = {
  list: (params: ControlListParams) =>
    apiJson<Paged<ComplianceControl>>(`/compliance/controls${queryString({ ...params })}`),
  get: (id: string) => apiJson<ComplianceControl>(`/compliance/controls/${enc(id)}`),
};

export const mappingsApi = {
  list: (params: MappingListParams) =>
    apiJson<Paged<ControlMapping>>(`/compliance/mappings${queryString({ ...params })}`),
  create: (input: CreateControlMappingInput) =>
    apiJson<ControlMapping>('/compliance/mappings', { method: 'POST', body: input }),
  review: (id: string, status: 'approved' | 'rejected') =>
    apiJson<ControlMapping>(`/compliance/mappings/${enc(id)}/review`, {
      method: 'PATCH',
      body: { status },
    }),
  remove: (id: string) => apiJson<void>(`/compliance/mappings/${enc(id)}`, { method: 'DELETE' }),
};
