import { z } from 'zod';
import { isoDateTime } from './common.js';

/** Framework family; used to route compliance checks (BIO2 → `bio`, NIST → `nist`, CIS → `cis`). */
export const frameworkFamilySchema = z.enum([
  'bio',
  'nist',
  'cis',
  'iso',
  'microsoft',
  'organisation',
  'other',
]);
export type FrameworkFamily = z.infer<typeof frameworkFamilySchema>;

/**
 * Licence situation of a framework's content. `restricted` content (for example CIS Benchmarks or
 * ISO standards) may only be imported from documents the organisation is licensed to use.
 */
export const licenceTypeSchema = z.enum(['public', 'open-licence', 'restricted']);
export type LicenceType = z.infer<typeof licenceTypeSchema>;

export const lifecycleStatusSchema = z.enum(['draft', 'current', 'superseded', 'withdrawn']);
export type LifecycleStatus = z.infer<typeof lifecycleStatusSchema>;

/**
 * Nature of a control statement, so answers can distinguish mandatory requirements from
 * recommendations, technical configuration guidance and organisational measures.
 */
export const requirementLevelSchema = z.enum([
  'mandatory',
  'recommended',
  'technical',
  'organisational',
  'informative',
]);
export type RequirementLevel = z.infer<typeof requirementLevelSchema>;

export const importFormatSchema = z.enum([
  'oscal-catalog',
  'controls-csv',
  'controls-json',
  'document',
]);
export type ImportFormat = z.infer<typeof importFormatSchema>;

export const frameworkVersionSchema = z.object({
  id: z.uuid(),
  frameworkId: z.uuid(),
  frameworkKey: z.string(),
  frameworkName: z.string(),
  version: z.string(),
  publicationDate: z.string().nullable(),
  effectiveDate: z.string().nullable(),
  lifecycleStatus: lifecycleStatusSchema,
  officialSourceUrl: z.string().nullable(),
  lastVerifiedAt: isoDateTime.nullable(),
  importFormat: importFormatSchema.nullable(),
  importedAt: isoDateTime.nullable(),
  controlCount: z.number().int(),
  documentId: z.uuid().nullable(),
  indexStatus: z.enum(['not-indexed', 'pending', 'processing', 'indexed', 'failed']),
  previousVersionId: z.uuid().nullable(),
  createdAt: isoDateTime,
});
export type FrameworkVersion = z.infer<typeof frameworkVersionSchema>;

export const complianceFrameworkSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  publisher: z.string(),
  description: z.string(),
  family: frameworkFamilySchema,
  officialSourceUrl: z.string().nullable(),
  licenceType: licenceTypeSchema,
  licenceNotes: z.string().nullable(),
  versions: z.array(frameworkVersionSchema),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type ComplianceFramework = z.infer<typeof complianceFrameworkSchema>;

export const createFrameworkInput = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/, 'Lower-case letters, digits and hyphens only'),
  name: z.string().trim().min(1).max(200),
  publisher: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(''),
  family: frameworkFamilySchema,
  officialSourceUrl: z
    .url({ protocol: /^https?$/ })
    .max(1000)
    .nullable()
    .default(null),
  licenceType: licenceTypeSchema,
  licenceNotes: z.string().max(2000).nullable().default(null),
});
export type CreateFrameworkInput = z.infer<typeof createFrameworkInput>;

export const updateFrameworkInput = createFrameworkInput.omit({ key: true }).partial();
export type UpdateFrameworkInput = z.infer<typeof updateFrameworkInput>;

/** Fields of a framework version import (multipart upload with field `file`, or `sourceUrl`). */
export const importFrameworkVersionInput = z.object({
  version: z.string().trim().min(1).max(60),
  format: importFormatSchema,
  publicationDate: z.iso.date().optional(),
  effectiveDate: z.iso.date().optional(),
  lifecycleStatus: lifecycleStatusSchema.default('current'),
  officialSourceUrl: z
    .url({ protocol: /^https$/ })
    .max(1000)
    .optional(),
  /** Download the content from this https URL instead of an upload (public-licence frameworks only). */
  sourceUrl: z
    .url({ protocol: /^https$/ })
    .max(1000)
    .optional(),
  /** Required for restricted frameworks: confirms the organisation is licensed to use the content. */
  // Multipart fields arrive as strings: only "true" (or boolean true) confirms; never coerce.
  licenceConfirmed: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .default(false),
  /** Default requirement level for imported controls when the format does not state it. */
  defaultRequirementLevel: requirementLevelSchema.default('mandatory'),
});
export type ImportFrameworkVersionInput = z.infer<typeof importFrameworkVersionInput>;

export const updateFrameworkVersionInput = z.object({
  publicationDate: z.iso.date().nullable().optional(),
  effectiveDate: z.iso.date().nullable().optional(),
  lifecycleStatus: lifecycleStatusSchema.optional(),
  officialSourceUrl: z
    .url({ protocol: /^https?$/ })
    .max(1000)
    .nullable()
    .optional(),
  markVerified: z.boolean().optional(),
});
export type UpdateFrameworkVersionInput = z.infer<typeof updateFrameworkVersionInput>;

export const complianceControlSchema = z.object({
  id: z.uuid(),
  frameworkVersionId: z.uuid(),
  frameworkKey: z.string(),
  frameworkName: z.string(),
  version: z.string(),
  controlId: z.string(),
  parentControlId: z.string().nullable(),
  title: z.string(),
  description: z.string().nullable(),
  requirement: z.string().nullable(),
  recommendation: z.string().nullable(),
  implementationGuidance: z.string().nullable(),
  applicability: z.string().nullable(),
  requirementLevel: requirementLevelSchema,
  relatedProducts: z.array(z.string()),
  sourceLocation: z.string().nullable(),
  lastVerifiedAt: isoDateTime.nullable(),
});
export type ComplianceControl = z.infer<typeof complianceControlSchema>;

export const controlQuery = z.object({
  frameworkVersionId: z.uuid().optional(),
  frameworkKey: z.string().max(64).optional(),
  search: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ControlQuery = z.infer<typeof controlQuery>;

/**
 * Origin of a cross-framework mapping. Only `official` mappings come from a publisher; AI
 * suggestions are never presented as official and need human review.
 */
export const mappingOriginSchema = z.enum(['official', 'organisation', 'suggested-ai']);
export type MappingOrigin = z.infer<typeof mappingOriginSchema>;
export const mappingRelationshipSchema = z.enum([
  'equivalent',
  'subset-of',
  'superset-of',
  'intersects',
  'related',
]);
export const mappingStatusSchema = z.enum(['proposed', 'approved', 'rejected']);

export const controlRefSchema = z.object({
  id: z.uuid(),
  controlId: z.string(),
  title: z.string(),
  frameworkName: z.string(),
  version: z.string(),
});

export const controlMappingSchema = z.object({
  id: z.uuid(),
  from: controlRefSchema,
  to: controlRefSchema,
  relationship: mappingRelationshipSchema,
  origin: mappingOriginSchema,
  status: mappingStatusSchema,
  rationale: z.string().nullable(),
  sourceReference: z.string().nullable(),
  createdBy: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  reviewedAt: isoDateTime.nullable(),
  createdAt: isoDateTime,
});
export type ControlMapping = z.infer<typeof controlMappingSchema>;

export const createControlMappingInput = z
  .object({
    fromControlId: z.uuid(),
    toControlId: z.uuid(),
    relationship: mappingRelationshipSchema,
    origin: z.enum(['official', 'organisation']),
    rationale: z.string().trim().max(2000).nullable().default(null),
    sourceReference: z.string().trim().max(1000).nullable().default(null),
  })
  .refine((v) => v.origin !== 'official' || !!v.sourceReference, {
    message: 'Official mappings require a reference to the publisher’s mapping document',
    path: ['sourceReference'],
  })
  .refine((v) => v.fromControlId !== v.toControlId, {
    message: 'A control cannot map to itself',
    path: ['toControlId'],
  });
export type CreateControlMappingInput = z.infer<typeof createControlMappingInput>;

export const reviewControlMappingInput = z.object({ status: z.enum(['approved', 'rejected']) });

export const controlMappingQuery = z.object({
  controlId: z.uuid().optional(),
  origin: mappingOriginSchema.optional(),
  status: mappingStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const importFrameworkVersionResultSchema = z.object({
  version: frameworkVersionSchema,
  controlCount: z.number().int(),
  skipped: z.array(z.object({ controlId: z.string(), reason: z.string() })),
});
export type ImportFrameworkVersionResult = z.infer<typeof importFrameworkVersionResultSchema>;
