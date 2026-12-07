import type {
  AiModel,
  AiProvider,
  ApplicationSettings,
  AssistantProfile,
  AuditLog,
  ConnectionTestResult,
  CreateAiModelInput,
  CreateAiProviderInput,
  CreateAssistantProfileInput,
  CreateMcpServerInput,
  McpServer,
  McpTool,
  Paged,
  UpdateAiModelInput,
  UpdateAiProviderInput,
  UpdateApplicationSettingsInput,
  UpdateAssistantProfileInput,
  UpdateMcpServerInput,
} from '@atlas365/shared-types';
import { apiJson, queryString } from './http';

const enc = encodeURIComponent;

export interface McpTestResponse {
  result: ConnectionTestResult;
  server: McpServer;
}

export const aiProvidersApi = {
  list: () => apiJson<AiProvider[]>('/admin/ai-providers'),
  create: (input: CreateAiProviderInput) =>
    apiJson<AiProvider>('/admin/ai-providers', { method: 'POST', body: input }),
  update: (id: string, input: UpdateAiProviderInput) =>
    apiJson<AiProvider>(`/admin/ai-providers/${enc(id)}`, { method: 'PATCH', body: input }),
  remove: (id: string) => apiJson<void>(`/admin/ai-providers/${enc(id)}`, { method: 'DELETE' }),
  test: (id: string, modelId?: string) =>
    apiJson<ConnectionTestResult>(`/admin/ai-providers/${enc(id)}/test`, {
      method: 'POST',
      body: modelId ? { modelId } : {},
    }),
};

export const aiModelsApi = {
  list: () => apiJson<AiModel[]>('/admin/ai-models'),
  create: (input: CreateAiModelInput) =>
    apiJson<AiModel>('/admin/ai-models', { method: 'POST', body: input }),
  update: (id: string, input: UpdateAiModelInput) =>
    apiJson<AiModel>(`/admin/ai-models/${enc(id)}`, { method: 'PATCH', body: input }),
  remove: (id: string) => apiJson<void>(`/admin/ai-models/${enc(id)}`, { method: 'DELETE' }),
  test: (id: string) =>
    apiJson<ConnectionTestResult>(`/admin/ai-models/${enc(id)}/test`, { method: 'POST', body: {} }),
};

export const profilesAdminApi = {
  list: () => apiJson<AssistantProfile[]>('/admin/assistant-profiles'),
  create: (input: CreateAssistantProfileInput) =>
    apiJson<AssistantProfile>('/admin/assistant-profiles', { method: 'POST', body: input }),
  update: (id: string, input: UpdateAssistantProfileInput) =>
    apiJson<AssistantProfile>(`/admin/assistant-profiles/${enc(id)}`, {
      method: 'PATCH',
      body: input,
    }),
  remove: (id: string) =>
    apiJson<void>(`/admin/assistant-profiles/${enc(id)}`, { method: 'DELETE' }),
};

export const mcpServersApi = {
  list: () => apiJson<McpServer[]>('/admin/mcp-servers'),
  get: (id: string) => apiJson<McpServer>(`/admin/mcp-servers/${enc(id)}`),
  create: (input: CreateMcpServerInput) =>
    apiJson<McpServer>('/admin/mcp-servers', { method: 'POST', body: input }),
  update: (id: string, input: UpdateMcpServerInput) =>
    apiJson<McpServer>(`/admin/mcp-servers/${enc(id)}`, { method: 'PATCH', body: input }),
  remove: (id: string) => apiJson<void>(`/admin/mcp-servers/${enc(id)}`, { method: 'DELETE' }),
  test: (id: string) =>
    apiJson<McpTestResponse>(`/admin/mcp-servers/${enc(id)}/test`, { method: 'POST', body: {} }),
  setToolAllowed: (serverId: string, toolId: string, allowed: boolean) =>
    apiJson<McpTool>(`/admin/mcp-servers/${enc(serverId)}/tools/${enc(toolId)}`, {
      method: 'PATCH',
      body: { allowed },
    }),
};

export const settingsApi = {
  get: () => apiJson<ApplicationSettings>('/admin/settings'),
  update: (input: UpdateApplicationSettingsInput) =>
    apiJson<ApplicationSettings>('/admin/settings', { method: 'PATCH', body: input }),
};

export const auditApi = {
  list: (params: { limit: number; offset: number; action?: string }) =>
    apiJson<Paged<AuditLog>>(`/admin/audit-logs${queryString(params)}`),
};
