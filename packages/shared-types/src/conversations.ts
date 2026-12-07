import { z } from 'zod';
import { isoDateTime } from './common.js';
import {
  citationSchema,
  researchActivitySchema,
  verificationSummarySchema,
  classificationSchema,
} from './research.js';

export const messageRoleSchema = z.enum(['user', 'assistant']);
export type MessageRole = z.infer<typeof messageRoleSchema>;

export const messageStatusSchema = z.enum(['complete', 'streaming', 'stopped', 'error']);
export type MessageStatus = z.infer<typeof messageStatusSchema>;

export const attachmentSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  mediaType: z.string(),
  sizeBytes: z.number().int(),
  sha256: z.string(),
  createdAt: isoDateTime,
});
export type Attachment = z.infer<typeof attachmentSchema>;

export const messageSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  role: messageRoleSchema,
  content: z.string(),
  status: messageStatusSchema,
  errorMessage: z.string().nullable(),
  profileKey: z.string().nullable(),
  modelId: z.uuid().nullable(),
  researchRunId: z.uuid().nullable(),
  citations: z.array(citationSchema),
  verification: verificationSummarySchema.nullable(),
  attachments: z.array(attachmentSchema),
  createdAt: isoDateTime,
});
export type Message = z.infer<typeof messageSchema>;

export const conversationSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  profileKey: z.string(),
  modelId: z.uuid().nullable(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type Conversation = z.infer<typeof conversationSchema>;

export const conversationDetailSchema = conversationSchema.extend({
  messages: z.array(messageSchema),
});
export type ConversationDetail = z.infer<typeof conversationDetailSchema>;

export const createConversationInput = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  profileKey: z.string().min(1).max(64).optional(),
  modelId: z.uuid().nullable().optional(),
});
export type CreateConversationInput = z.infer<typeof createConversationInput>;

export const updateConversationInput = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  profileKey: z.string().min(1).max(64).optional(),
  modelId: z.uuid().nullable().optional(),
});
export type UpdateConversationInput = z.infer<typeof updateConversationInput>;

export const MAX_MESSAGE_LENGTH = 20_000;

export const sendMessageInput = z.object({
  content: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  profileKey: z.string().min(1).max(64).optional(),
  modelId: z.uuid().nullable().optional(),
  attachmentIds: z.array(z.uuid()).max(5).optional(),
});
export type SendMessageInput = z.infer<typeof sendMessageInput>;

/** Text formats accepted as chat attachments (configuration review use case). */
export const ATTACHMENT_EXTENSIONS = [
  '.txt',
  '.md',
  '.json',
  '.ps1',
  '.psm1',
  '.psd1',
  '.xml',
  '.yaml',
  '.yml',
  '.csv',
  '.log',
] as const;
export const MAX_ATTACHMENT_BYTES = 512 * 1024;

/**
 * Server-Sent Events emitted while an assistant answer is being researched and generated.
 * Every `activity` event corresponds to real backend work.
 */
export const streamEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('run.started'),
    runId: z.uuid(),
    conversationId: z.uuid(),
    userMessage: messageSchema,
    assistantMessageId: z.uuid(),
  }),
  z.object({ type: z.literal('activity'), activity: researchActivitySchema }),
  z.object({ type: z.literal('classification'), classification: classificationSchema }),
  z.object({ type: z.literal('evidence'), citations: z.array(citationSchema) }),
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('completed'), message: messageSchema }),
  z.object({
    type: z.literal('error'),
    message: z.string(),
    code: z.string(),
    assistantMessage: messageSchema.nullable(),
  }),
]);
export type StreamEvent = z.infer<typeof streamEventSchema>;
