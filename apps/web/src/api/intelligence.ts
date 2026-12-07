import type {
  ImpactAssessment,
  IntelligenceCategory,
  IntelligenceFlag,
  IntelligenceItem,
  IntelligenceItemDetail,
  IntelligenceSource,
  IntelligenceSummary,
  IntelligenceSyncResult,
  NotificationList,
  Paged,
  UpdateIntelligenceSourceInput,
} from '@atlas365/shared-types';
import { apiJson, queryString } from './http';

const enc = encodeURIComponent;

export interface IntelligenceItemListParams {
  limit: number;
  offset: number;
  category?: IntelligenceCategory;
  flag?: IntelligenceFlag;
  sourceId?: string;
  domain?: string;
  search?: string;
  /** ISO-8601 timestamp. */
  changedSince?: string;
  includeRemoved?: boolean;
}

export const intelligenceApi = {
  summary: () => apiJson<IntelligenceSummary>('/intelligence/summary'),
  items: ({ includeRemoved, ...params }: IntelligenceItemListParams) =>
    apiJson<Paged<IntelligenceItem>>(
      `/intelligence/items${queryString({ ...params, includeRemoved: includeRemoved ? 'true' : undefined })}`,
    ),
  item: (id: string) => apiJson<IntelligenceItemDetail>(`/intelligence/items/${enc(id)}`),
  /** Synchronous: the API generates the assessment before responding (can take 1–2 minutes). */
  assess: (id: string) =>
    apiJson<ImpactAssessment>(`/intelligence/items/${enc(id)}/assessments`, {
      method: 'POST',
      body: {},
    }),
  sources: () => apiJson<IntelligenceSource[]>('/intelligence/sources'),
  updateSource: (id: string, input: UpdateIntelligenceSourceInput) =>
    apiJson<IntelligenceSource>(`/intelligence/sources/${enc(id)}`, {
      method: 'PATCH',
      body: input,
    }),
  syncSource: (id: string) =>
    apiJson<IntelligenceSyncResult>(`/intelligence/sources/${enc(id)}/sync`, {
      method: 'POST',
      body: {},
    }),
};

export const notificationsApi = {
  list: (limit: number) => apiJson<NotificationList>(`/notifications${queryString({ limit })}`),
  markRead: (target: { ids: string[] } | { all: true }) =>
    apiJson<void>('/notifications/read', { method: 'POST', body: target }),
};
