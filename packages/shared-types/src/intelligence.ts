import { z } from 'zod';
import { isoDateTime } from './common.js';
import { citationSchema, verificationSummarySchema } from './research.js';

/** Monitored feed types. Each is an official, publicly published machine-readable source. */
export const intelligenceSourceKindSchema = z.enum([
  'm365-roadmap',
  'msrc-cvrf',
  'rss',
  'learn-page',
  'github-releases',
]);
export type IntelligenceSourceKind = z.infer<typeof intelligenceSourceKindSchema>;

export const intelligenceCategorySchema = z.enum([
  'update',
  'security-advisory',
  'framework-update',
]);
export type IntelligenceCategory = z.infer<typeof intelligenceCategorySchema>;

/** Signals detected in item content (application logic). `deprecation` drives the deprecation view. */
export const intelligenceFlagSchema = z.enum([
  'preview',
  'general-availability',
  'deprecation',
  'licensing',
  'critical',
]);
export type IntelligenceFlag = z.infer<typeof intelligenceFlagSchema>;

export const intelligenceSourceSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  description: z.string(),
  kind: intelligenceSourceKindSchema,
  endpoint: z.string(),
  category: intelligenceCategorySchema,
  enabled: z.boolean(),
  syncIntervalHours: z.number().int(),
  lastSyncedAt: isoDateTime.nullable(),
  lastSyncStatus: z.enum(['never', 'running', 'succeeded', 'failed']),
  lastError: z.string().nullable(),
  /** Set after the first successful sync; changes are only notified after the baseline exists. */
  baselineCompletedAt: isoDateTime.nullable(),
  itemCount: z.number().int(),
});
export type IntelligenceSource = z.infer<typeof intelligenceSourceSchema>;

export const updateIntelligenceSourceInput = z.object({
  enabled: z.boolean().optional(),
  syncIntervalHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .optional(),
});
export type UpdateIntelligenceSourceInput = z.infer<typeof updateIntelligenceSourceInput>;

export const intelligenceSyncResultSchema = z.object({
  fetched: z.number().int(),
  created: z.number().int(),
  changed: z.number().int(),
  unchanged: z.number().int(),
  removed: z.number().int(),
  notifications: z.number().int(),
});
export type IntelligenceSyncResult = z.infer<typeof intelligenceSyncResultSchema>;

export const intelligenceItemSchema = z.object({
  id: z.uuid(),
  sourceId: z.uuid(),
  sourceName: z.string(),
  externalId: z.string(),
  category: intelligenceCategorySchema,
  title: z.string(),
  summary: z.string(),
  url: z.string().nullable(),
  products: z.array(z.string()),
  domains: z.array(z.string()),
  status: z.string().nullable(),
  releasePhases: z.array(z.string()),
  severity: z.string().nullable(),
  flags: z.array(intelligenceFlagSchema),
  /** Dates as published by the source. `plannedDate` is free text (e.g. "February CY2027"). */
  publishedAt: isoDateTime.nullable(),
  modifiedAt: isoDateTime.nullable(),
  plannedDate: z.string().nullable(),
  /** Dates recorded by Atlas365. */
  firstSeenAt: isoDateTime,
  lastSeenAt: isoDateTime,
  version: z.number().int(),
  removedAt: isoDateTime.nullable(),
});
export type IntelligenceItem = z.infer<typeof intelligenceItemSchema>;

export const intelligenceChangeSchema = z.object({
  field: z.string(),
  from: z.unknown(),
  to: z.unknown(),
});

export const intelligenceItemVersionSchema = z.object({
  version: z.number().int(),
  retrievedAt: isoDateTime,
  changes: z.array(intelligenceChangeSchema),
});

export const impactAssessmentSchema = z.object({
  id: z.uuid(),
  itemId: z.uuid(),
  status: z.enum(['completed', 'failed']),
  content: z.string(),
  citations: z.array(citationSchema),
  verification: verificationSummarySchema.nullable(),
  error: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: isoDateTime,
});
export type ImpactAssessment = z.infer<typeof impactAssessmentSchema>;

export const intelligenceItemDetailSchema = intelligenceItemSchema.extend({
  versions: z.array(intelligenceItemVersionSchema),
  assessments: z.array(impactAssessmentSchema),
});
export type IntelligenceItemDetail = z.infer<typeof intelligenceItemDetailSchema>;

export const intelligenceItemQuery = z.object({
  category: intelligenceCategorySchema.optional(),
  flag: intelligenceFlagSchema.optional(),
  sourceId: z.uuid().optional(),
  domain: z.string().max(64).optional(),
  search: z.string().max(200).optional(),
  changedSince: z.iso.datetime().optional(),
  includeRemoved: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default(false),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type IntelligenceItemQuery = z.infer<typeof intelligenceItemQuery>;

export const intelligenceSummarySchema = z.object({
  totals: z.object({
    updates: z.number().int(),
    securityAdvisories: z.number().int(),
    deprecations: z.number().int(),
    frameworkUpdates: z.number().int(),
  }),
  changedLast14Days: z.array(intelligenceItemSchema),
  deprecations: z.array(intelligenceItemSchema),
  criticalAdvisories: z.array(intelligenceItemSchema),
  sources: z.array(intelligenceSourceSchema),
});
export type IntelligenceSummary = z.infer<typeof intelligenceSummarySchema>;

export const notificationSchema = z.object({
  id: z.uuid(),
  kind: z.enum([
    'new-advisory',
    'deprecation',
    'framework-update',
    'item-changed',
    'source-failure',
  ]),
  title: z.string(),
  body: z.string(),
  itemId: z.uuid().nullable(),
  read: z.boolean(),
  createdAt: isoDateTime,
});
export type Notification = z.infer<typeof notificationSchema>;

export const notificationListSchema = z.object({
  items: z.array(notificationSchema),
  total: z.number().int(),
  unread: z.number().int(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;
