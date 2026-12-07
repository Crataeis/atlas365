import type { ControlListParams, MappingListParams } from '../api/compliance';
import type { IntelligenceItemListParams } from '../api/intelligence';
import type { DocumentListParams, IngestionRunListParams } from '../api/knowledge';

export const queryKeys = {
  me: ['me'] as const,
  overview: ['overview'] as const,
  conversations: ['conversations'] as const,
  conversationList: (limit: number, offset: number) =>
    ['conversations', 'list', limit, offset] as const,
  conversation: (id: string) => ['conversation', id] as const,
  profiles: ['assistant', 'profiles'] as const,
  models: ['assistant', 'models'] as const,
  researchRun: (id: string) => ['research-run', id] as const,
  admin: {
    providers: ['admin', 'ai-providers'] as const,
    models: ['admin', 'ai-models'] as const,
    profiles: ['admin', 'assistant-profiles'] as const,
    mcpServers: ['admin', 'mcp-servers'] as const,
    settings: ['admin', 'settings'] as const,
    audit: (limit: number, offset: number, action: string) =>
      ['admin', 'audit-logs', limit, offset, action] as const,
  },
  /** Every knowledge query starts with `knowledge`, so mutations can invalidate them together. */
  knowledge: {
    all: ['knowledge'] as const,
    sources: ['knowledge', 'sources'] as const,
    documents: (params: DocumentListParams) => ['knowledge', 'documents', params] as const,
    document: (id: string) => ['knowledge', 'document', id] as const,
    chunks: (id: string, limit: number, offset: number) =>
      ['knowledge', 'document', id, 'chunks', limit, offset] as const,
    ingestionRuns: (params: IngestionRunListParams) =>
      ['knowledge', 'ingestion-runs', params] as const,
    domains: ['knowledge', 'domains'] as const,
  },
  /** Every compliance query starts with `compliance`. */
  compliance: {
    all: ['compliance'] as const,
    frameworks: ['compliance', 'frameworks'] as const,
    framework: (id: string) => ['compliance', 'framework', id] as const,
    controls: (params: ControlListParams) => ['compliance', 'controls', params] as const,
    control: (id: string) => ['compliance', 'control', id] as const,
    mappingsAll: ['compliance', 'mappings'] as const,
    mappings: (params: MappingListParams) => ['compliance', 'mappings', params] as const,
  },
  /** Every intelligence query starts with `intelligence`. */
  intelligence: {
    all: ['intelligence'] as const,
    summary: ['intelligence', 'summary'] as const,
    items: (params: IntelligenceItemListParams) => ['intelligence', 'items', params] as const,
    item: (id: string) => ['intelligence', 'item', id] as const,
    sources: ['intelligence', 'sources'] as const,
  },
  notificationsAll: ['notifications'] as const,
  notifications: (limit: number) => ['notifications', limit] as const,
};
