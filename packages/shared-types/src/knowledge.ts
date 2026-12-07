import { z } from 'zod';
import { appRoleSchema } from './auth.js';
import { isoDateTime } from './common.js';

/**
 * Data classification of knowledge content. Determines which AI providers may process it:
 * `public` needs a provider with approved data processing; `internal` and `confidential` also
 * need the provider's document-content approval (`allowAttachmentContent`).
 */
export const dataClassificationSchema = z.enum(['public', 'internal', 'confidential']);
export type DataClassification = z.infer<typeof dataClassificationSchema>;

export const knowledgeSourceKindSchema2 = z.enum(['upload', 'website']);
export type KnowledgeSourceType = z.infer<typeof knowledgeSourceKindSchema2>;

/** How the orchestrator uses a source's content. Framework content is managed by the compliance engine. */
export const knowledgeSourceCategorySchema = z.enum([
  'internal-knowledge',
  'organisation-policy',
  'compliance-framework',
]);
export type KnowledgeSourceCategory = z.infer<typeof knowledgeSourceCategorySchema>;

export const syncStatusSchema = z.enum(['never', 'running', 'succeeded', 'failed']);

export const knowledgeSourceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  type: knowledgeSourceKindSchema2,
  category: knowledgeSourceCategorySchema,
  classification: dataClassificationSchema,
  domains: z.array(z.string()),
  /** Website sources: approved page URLs that may be fetched (robots.txt is respected). */
  websiteUrls: z.array(z.string()),
  /** Roles allowed to read this source (empty: all roles with knowledge:read). Administrators always have access. */
  allowedRoles: z.array(appRoleSchema),
  licenceNotes: z.string().nullable(),
  enabled: z.boolean(),
  syncIntervalHours: z.number().int().nullable(),
  lastSyncedAt: isoDateTime.nullable(),
  lastSyncStatus: syncStatusSchema,
  documentCount: z.number().int(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type KnowledgeSource = z.infer<typeof knowledgeSourceSchema>;

export const createKnowledgeSourceInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).default(''),
    type: knowledgeSourceKindSchema2,
    category: z.enum(['internal-knowledge', 'organisation-policy']).default('internal-knowledge'),
    classification: dataClassificationSchema.default('internal'),
    domains: z.array(z.string().max(64)).max(40).default([]),
    // http is only accepted for hosts on OUTBOUND_PRIVATE_HOST_ALLOWLIST (enforced by the API).
    websiteUrls: z
      .array(z.url({ protocol: /^https?$/ }).max(1000))
      .max(200)
      .default([]),
    allowedRoles: z.array(appRoleSchema).max(6).default([]),
    licenceNotes: z.string().max(2000).nullable().optional(),
    enabled: z.boolean().default(true),
    syncIntervalHours: z
      .number()
      .int()
      .min(1)
      .max(24 * 90)
      .nullable()
      .default(null),
  })
  .refine((v) => v.type !== 'website' || v.websiteUrls.length > 0, {
    message: 'Website sources need at least one approved URL',
    path: ['websiteUrls'],
  });
export type CreateKnowledgeSourceInput = z.infer<typeof createKnowledgeSourceInput>;

export const updateKnowledgeSourceInput = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  category: z.enum(['internal-knowledge', 'organisation-policy']).optional(),
  classification: dataClassificationSchema.optional(),
  domains: z.array(z.string().max(64)).max(40).optional(),
  websiteUrls: z
    .array(z.url({ protocol: /^https?$/ }).max(1000))
    .max(200)
    .optional(),
  allowedRoles: z.array(appRoleSchema).max(6).optional(),
  licenceNotes: z.string().max(2000).nullable().optional(),
  enabled: z.boolean().optional(),
  syncIntervalHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 90)
    .nullable()
    .optional(),
});
export type UpdateKnowledgeSourceInput = z.infer<typeof updateKnowledgeSourceInput>;

export const documentStatusSchema = z.enum(['pending', 'processing', 'indexed', 'failed']);
export type DocumentStatus = z.infer<typeof documentStatusSchema>;

export const documentVersionSchema = z.object({
  id: z.uuid(),
  versionNumber: z.number().int(),
  status: z.enum(['pending', 'processing', 'indexed', 'failed', 'superseded']),
  contentHash: z.string(),
  sizeBytes: z.number().int(),
  mediaType: z.string(),
  pageCount: z.number().int().nullable(),
  chunkCount: z.number().int(),
  embeddedChunkCount: z.number().int(),
  embeddingModel: z.string().nullable(),
  publishedAt: isoDateTime.nullable(),
  effectiveAt: isoDateTime.nullable(),
  modifiedAt: isoDateTime.nullable(),
  retrievedAt: isoDateTime,
  indexedAt: isoDateTime.nullable(),
  supersededAt: isoDateTime.nullable(),
  attempts: z.number().int(),
  error: z.string().nullable(),
  createdAt: isoDateTime,
});
export type DocumentVersion = z.infer<typeof documentVersionSchema>;

export const knowledgeDocumentSchema = z.object({
  id: z.uuid(),
  sourceId: z.uuid(),
  sourceName: z.string(),
  title: z.string(),
  originalUri: z.string(),
  classification: dataClassificationSchema,
  status: documentStatusSchema,
  frameworkVersionId: z.uuid().nullable(),
  currentVersion: documentVersionSchema.nullable(),
  versionCount: z.number().int(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type KnowledgeDocument = z.infer<typeof knowledgeDocumentSchema>;

export const documentDetailSchema = knowledgeDocumentSchema.extend({
  versions: z.array(documentVersionSchema),
});
export type DocumentDetail = z.infer<typeof documentDetailSchema>;

export const documentChunkSchema = z.object({
  id: z.uuid(),
  ordinal: z.number().int(),
  headingPath: z.string().nullable(),
  pageFrom: z.number().int().nullable(),
  pageTo: z.number().int().nullable(),
  controlId: z.string().nullable(),
  text: z.string(),
  embedded: z.boolean(),
});
export type DocumentChunk = z.infer<typeof documentChunkSchema>;

export const documentQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sourceId: z.uuid().optional(),
  status: documentStatusSchema.optional(),
  search: z.string().max(200).optional(),
});
export type DocumentQuery = z.infer<typeof documentQuery>;

/** Accepted upload formats for knowledge documents. */
export const DOCUMENT_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.md',
  '.markdown',
  '.txt',
  '.json',
  '.html',
  '.htm',
] as const;
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

/** Multipart fields accompanying a document upload (file field: `file`). */
export const uploadDocumentFields = z.object({
  sourceId: z.uuid(),
  title: z.string().trim().min(1).max(300).optional(),
  classification: dataClassificationSchema.optional(),
  publishedAt: z.iso.date().optional(),
  effectiveAt: z.iso.date().optional(),
});
export type UploadDocumentFields = z.infer<typeof uploadDocumentFields>;

export const ingestionTriggerSchema = z.enum([
  'upload',
  'reindex',
  'sync',
  'framework-import',
  'retry',
]);
export const ingestionRunStatusSchema = z.enum([
  'queued',
  'running',
  'succeeded',
  'failed',
  'skipped',
]);

export const ingestionRunSchema = z.object({
  id: z.uuid(),
  sourceId: z.uuid().nullable(),
  sourceName: z.string().nullable(),
  documentId: z.uuid().nullable(),
  documentTitle: z.string().nullable(),
  trigger: ingestionTriggerSchema,
  status: ingestionRunStatusSchema,
  detail: z.string().nullable(),
  stats: z.record(z.string(), z.number()),
  error: z.string().nullable(),
  startedAt: isoDateTime,
  finishedAt: isoDateTime.nullable(),
});
export type IngestionRun = z.infer<typeof ingestionRunSchema>;

export const ingestionRunQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sourceId: z.uuid().optional(),
  status: ingestionRunStatusSchema.optional(),
});

export const knowledgeSearchInput = z.object({
  query: z.string().trim().min(2).max(1000),
  sourceIds: z.array(z.uuid()).max(50).optional(),
  frameworkVersionIds: z.array(z.uuid()).max(50).optional(),
  categories: z.array(knowledgeSourceCategorySchema).optional(),
  limit: z.number().int().min(1).max(50).default(10),
});
export type KnowledgeSearchInput = z.infer<typeof knowledgeSearchInput>;

export const knowledgeSearchHitSchema = z.object({
  chunkId: z.uuid(),
  documentId: z.uuid(),
  documentTitle: z.string(),
  sourceName: z.string(),
  category: knowledgeSourceCategorySchema,
  headingPath: z.string().nullable(),
  pageFrom: z.number().int().nullable(),
  pageTo: z.number().int().nullable(),
  controlId: z.string().nullable(),
  frameworkVersionId: z.uuid().nullable(),
  text: z.string(),
  score: z.number(),
  matchedBy: z.array(z.enum(['semantic', 'full-text'])),
});
export type KnowledgeSearchHit = z.infer<typeof knowledgeSearchHitSchema>;

export const knowledgeSearchResultSchema = z.object({
  hits: z.array(knowledgeSearchHitSchema),
  semanticSearch: z.boolean(),
  notice: z.string().nullable(),
});
export type KnowledgeSearchResult = z.infer<typeof knowledgeSearchResultSchema>;

export const uploadDocumentResultSchema = z.object({
  status: z.enum(['created', 'unchanged']),
  document: knowledgeDocumentSchema,
});
export type UploadDocumentResult = z.infer<typeof uploadDocumentResultSchema>;

export const syncResultSchema = z.object({
  pages: z.number().int(),
  changed: z.number().int(),
  unchanged: z.number().int(),
  failed: z.number().int(),
});
export type SyncResult = z.infer<typeof syncResultSchema>;

export const createKnowledgeDomainInput = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/, 'Lower-case letters, digits and hyphens only'),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).default(''),
  keywords: z.array(z.string().trim().min(2).max(80)).max(100).default([]),
  enabled: z.boolean().default(true),
});
export type CreateKnowledgeDomainInput = z.infer<typeof createKnowledgeDomainInput>;

export const updateKnowledgeDomainInput = createKnowledgeDomainInput.omit({ key: true }).partial();
export type UpdateKnowledgeDomainInput = z.infer<typeof updateKnowledgeDomainInput>;
