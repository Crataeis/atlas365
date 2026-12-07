import type {
  AiModel,
  AssistantProfile,
  Attachment,
  Conversation,
  ConversationDetail,
  CreateConversationInput,
  Paged,
  ResearchRun,
  SendMessageInput,
  StreamEvent,
  UpdateConversationInput,
} from '@atlas365/shared-types';
import { apiJson, queryString } from './http';
import { postEventStream } from './stream';

const enc = encodeURIComponent;

export interface StreamHandlers {
  signal: AbortSignal;
  onEvent: (event: StreamEvent) => void;
}

export const conversationsApi = {
  list: (params: { limit?: number; offset?: number } = {}) =>
    apiJson<Paged<Conversation>>(`/conversations${queryString(params)}`),
  get: (id: string) => apiJson<ConversationDetail>(`/conversations/${enc(id)}`),
  create: (input: CreateConversationInput) =>
    apiJson<Conversation>('/conversations', { method: 'POST', body: input }),
  update: (id: string, input: UpdateConversationInput) =>
    apiJson<Conversation>(`/conversations/${enc(id)}`, { method: 'PATCH', body: input }),
  remove: (id: string) => apiJson<void>(`/conversations/${enc(id)}`, { method: 'DELETE' }),
  uploadAttachment: (conversationId: string, file: File, signal?: AbortSignal) => {
    const form = new FormData();
    form.append('file', file, file.name);
    return apiJson<Attachment>(`/conversations/${enc(conversationId)}/attachments`, {
      method: 'POST',
      body: form,
      signal,
    });
  },
  sendMessage: (conversationId: string, input: SendMessageInput, handlers: StreamHandlers) =>
    postEventStream({
      path: `/conversations/${enc(conversationId)}/messages`,
      body: input,
      ...handlers,
    }),
  regenerate: (conversationId: string, assistantMessageId: string, handlers: StreamHandlers) =>
    postEventStream({
      path: `/conversations/${enc(conversationId)}/messages/${enc(assistantMessageId)}/regenerate`,
      body: {},
      ...handlers,
    }),
};

export const assistantApi = {
  profiles: () => apiJson<AssistantProfile[]>('/assistant/profiles'),
  models: () => apiJson<AiModel[]>('/assistant/models'),
  researchRun: (id: string) => apiJson<ResearchRun>(`/research-runs/${enc(id)}`),
};
