import { z } from 'zod';
import { isoDateTime, languageSchema } from './common.js';

// ---------------------------------------------------------------------------
// AI providers and models
// ---------------------------------------------------------------------------

export const aiProviderTypeSchema = z.enum(['azure-openai', 'openai-compatible']);
export type AiProviderType = z.infer<typeof aiProviderTypeSchema>;

/**
 * - `api-key`: key stored encrypted in the database (or referenced from an environment variable)
 * - `entra-id`: Microsoft Entra ID token via DefaultAzureCredential (managed identity, workload identity, Azure CLI)
 * - `none`: no authentication (e.g. a local Ollama endpoint)
 */
export const aiProviderAuthTypeSchema = z.enum(['api-key', 'entra-id', 'none']);
export type AiProviderAuthType = z.infer<typeof aiProviderAuthTypeSchema>;

export const secretSourceSchema = z.enum(['database', 'environment']);

export const aiProviderSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  type: aiProviderTypeSchema,
  endpoint: z.string(),
  authType: aiProviderAuthTypeSchema,
  /** True when an API key is available. The key itself is never returned. */
  apiKeyConfigured: z.boolean(),
  secretSource: secretSourceSchema.nullable(),
  apiKeyEnvVar: z.string().nullable(),
  enabled: z.boolean(),
  dataProcessingApproved: z.boolean(),
  dataProcessingApprovedBy: z.string().nullable(),
  dataProcessingApprovedAt: isoDateTime.nullable(),
  dataProcessingNotes: z.string().nullable(),
  allowAttachmentContent: z.boolean(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type AiProvider = z.infer<typeof aiProviderSchema>;

const envVarName = z
  .string()
  .regex(/^[A-Z_][A-Z0-9_]{0,127}$/, 'Must be an upper-case environment variable name');

export const createAiProviderInput = z.object({
  name: z.string().trim().min(1).max(100),
  type: aiProviderTypeSchema,
  endpoint: z.url({ protocol: /^https?$/ }).max(500),
  authType: aiProviderAuthTypeSchema,
  apiKey: z.string().min(1).max(500).optional(),
  apiKeyEnvVar: envVarName.optional(),
  enabled: z.boolean().default(true),
  dataProcessingApproved: z.boolean().default(false),
  dataProcessingNotes: z.string().max(2000).optional(),
  allowAttachmentContent: z.boolean().default(false),
});
export type CreateAiProviderInput = z.infer<typeof createAiProviderInput>;

export const updateAiProviderInput = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  endpoint: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .optional(),
  authType: aiProviderAuthTypeSchema.optional(),
  /** A string replaces the stored key, `null` removes it, omitted keeps it. */
  apiKey: z.string().min(1).max(500).nullable().optional(),
  apiKeyEnvVar: envVarName.nullable().optional(),
  enabled: z.boolean().optional(),
  dataProcessingApproved: z.boolean().optional(),
  dataProcessingNotes: z.string().max(2000).nullable().optional(),
  allowAttachmentContent: z.boolean().optional(),
});
export type UpdateAiProviderInput = z.infer<typeof updateAiProviderInput>;

export const aiModelPurposeSchema = z.enum(['chat', 'embedding']);
export type AiModelPurpose = z.infer<typeof aiModelPurposeSchema>;

/**
 * Fixed embedding dimensionality of the vector index. Embedding models must produce (or be
 * configured to produce) vectors of this size, e.g. text-embedding-3-small/large with
 * `dimensions: 1536`.
 */
export const EMBEDDING_DIMENSIONS = 1536;

export const aiModelSchema = z.object({
  id: z.uuid(),
  providerId: z.uuid(),
  providerName: z.string(),
  displayName: z.string(),
  /** Azure OpenAI deployment name, or the model name for OpenAI-compatible endpoints. */
  deploymentName: z.string(),
  purpose: aiModelPurposeSchema,
  supportsStructuredOutput: z.boolean(),
  maxOutputTokens: z.number().int().nullable(),
  inputCostPerMillionTokens: z.number().nullable(),
  outputCostPerMillionTokens: z.number().nullable(),
  isDefault: z.boolean(),
  enabled: z.boolean(),
  /** True when the model and its provider are enabled and data processing is approved. */
  available: z.boolean(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type AiModel = z.infer<typeof aiModelSchema>;

export const createAiModelInput = z.object({
  providerId: z.uuid(),
  displayName: z.string().trim().min(1).max(100),
  deploymentName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9._:/-]+$/, 'Invalid deployment or model name'),
  purpose: aiModelPurposeSchema.default('chat'),
  supportsStructuredOutput: z.boolean().default(true),
  maxOutputTokens: z.number().int().min(256).max(128_000).nullable().optional(),
  inputCostPerMillionTokens: z.number().min(0).nullable().optional(),
  outputCostPerMillionTokens: z.number().min(0).nullable().optional(),
  isDefault: z.boolean().default(false),
  enabled: z.boolean().default(true),
});
export type CreateAiModelInput = z.infer<typeof createAiModelInput>;

export const updateAiModelInput = createAiModelInput
  .omit({ providerId: true, purpose: true })
  .partial();
export type UpdateAiModelInput = z.infer<typeof updateAiModelInput>;

export const connectionTestResultSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  durationMs: z.number().int(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type ConnectionTestResult = z.infer<typeof connectionTestResultSchema>;

// ---------------------------------------------------------------------------
// Assistant profiles (operating modes)
// ---------------------------------------------------------------------------

export const complianceAnalysisModeSchema = z.enum(['auto', 'always', 'never']);
export type ComplianceAnalysisMode = z.infer<typeof complianceAnalysisModeSchema>;

export const assistantProfileSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  description: z.string(),
  instructions: z.string(),
  complianceAnalysis: complianceAnalysisModeSchema,
  language: languageSchema,
  maxEvidenceItems: z.number().int(),
  fetchFullArticles: z.number().int(),
  temperature: z.number().nullable(),
  defaultModelId: z.uuid().nullable(),
  enabled: z.boolean(),
  isBuiltIn: z.boolean(),
  sortOrder: z.number().int(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type AssistantProfile = z.infer<typeof assistantProfileSchema>;

const profileFields = {
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500),
  instructions: z.string().trim().min(1).max(8000),
  complianceAnalysis: complianceAnalysisModeSchema,
  language: languageSchema,
  maxEvidenceItems: z.number().int().min(1).max(20),
  fetchFullArticles: z.number().int().min(0).max(3),
  temperature: z.number().min(0).max(2).nullable(),
  defaultModelId: z.uuid().nullable(),
  enabled: z.boolean(),
  sortOrder: z.number().int().min(0).max(1000),
};

export const createAssistantProfileInput = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/, 'Lower-case letters, digits and hyphens only'),
  ...profileFields,
  description: profileFields.description.default(''),
  complianceAnalysis: profileFields.complianceAnalysis.default('auto'),
  language: profileFields.language.default('auto'),
  maxEvidenceItems: profileFields.maxEvidenceItems.default(8),
  fetchFullArticles: profileFields.fetchFullArticles.default(1),
  temperature: profileFields.temperature.default(null),
  defaultModelId: profileFields.defaultModelId.default(null),
  enabled: profileFields.enabled.default(true),
  sortOrder: profileFields.sortOrder.default(100),
});
export type CreateAssistantProfileInput = z.infer<typeof createAssistantProfileInput>;

export const updateAssistantProfileInput = z.object(profileFields).partial();
export type UpdateAssistantProfileInput = z.infer<typeof updateAssistantProfileInput>;

// ---------------------------------------------------------------------------
// MCP servers
// ---------------------------------------------------------------------------

export const mcpTransportSchema = z.enum(['streamable-http', 'sse']);
export type McpTransport = z.infer<typeof mcpTransportSchema>;

export const mcpAuthTypeSchema = z.enum(['none', 'bearer', 'header']);
export type McpAuthType = z.infer<typeof mcpAuthTypeSchema>;

/** Role of a server in the research pipeline. `microsoft-learn` is the primary documentation source. */
export const mcpServerRoleSchema = z.enum(['microsoft-learn', 'generic']);
export type McpServerRole = z.infer<typeof mcpServerRoleSchema>;

export const mcpConnectionStatusSchema = z.enum(['unknown', 'connected', 'error']);
export type McpConnectionStatus = z.infer<typeof mcpConnectionStatusSchema>;

/** Capability inferred by validating a discovered tool's input schema. */
export const mcpToolCapabilitySchema = z.enum(['search', 'fetch', 'code-search']);
export type McpToolCapability = z.infer<typeof mcpToolCapabilitySchema>;

export const mcpToolSchema = z.object({
  id: z.uuid(),
  serverId: z.uuid(),
  name: z.string(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  inputSchema: z.record(z.string(), z.unknown()),
  readOnlyHint: z.boolean().nullable(),
  capability: mcpToolCapabilitySchema.nullable(),
  allowed: z.boolean(),
  discoveredAt: isoDateTime,
  lastSeenAt: isoDateTime,
});
export type McpTool = z.infer<typeof mcpToolSchema>;

export const mcpServerSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  endpoint: z.string(),
  transport: mcpTransportSchema,
  authType: mcpAuthTypeSchema,
  authHeaderName: z.string().nullable(),
  secretConfigured: z.boolean(),
  role: mcpServerRoleSchema,
  enabled: z.boolean(),
  timeoutMs: z.number().int(),
  maxResponseBytes: z.number().int(),
  status: mcpConnectionStatusSchema,
  serverName: z.string().nullable(),
  serverVersion: z.string().nullable(),
  lastConnectedAt: isoDateTime.nullable(),
  lastCheckedAt: isoDateTime.nullable(),
  lastError: z.string().nullable(),
  tools: z.array(mcpToolSchema),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type McpServer = z.infer<typeof mcpServerSchema>;

const headerName = z.string().regex(/^[A-Za-z0-9-]{1,64}$/, 'Invalid header name');

export const createMcpServerInput = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).default(''),
  endpoint: z.url({ protocol: /^https?$/ }).max(500),
  transport: mcpTransportSchema.default('streamable-http'),
  authType: mcpAuthTypeSchema.default('none'),
  authHeaderName: headerName.optional(),
  secret: z.string().min(1).max(4000).optional(),
  role: mcpServerRoleSchema.default('generic'),
  enabled: z.boolean().default(false),
  timeoutMs: z.number().int().min(1000).max(120_000).default(20_000),
  maxResponseBytes: z
    .number()
    .int()
    .min(16 * 1024)
    .max(10 * 1024 * 1024)
    .default(2 * 1024 * 1024),
});
export type CreateMcpServerInput = z.infer<typeof createMcpServerInput>;

export const updateMcpServerInput = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  endpoint: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .optional(),
  transport: mcpTransportSchema.optional(),
  authType: mcpAuthTypeSchema.optional(),
  authHeaderName: headerName.nullable().optional(),
  secret: z.string().min(1).max(4000).nullable().optional(),
  enabled: z.boolean().optional(),
  timeoutMs: z.number().int().min(1000).max(120_000).optional(),
  maxResponseBytes: z
    .number()
    .int()
    .min(16 * 1024)
    .max(10 * 1024 * 1024)
    .optional(),
});
export type UpdateMcpServerInput = z.infer<typeof updateMcpServerInput>;

export const updateMcpToolInput = z.object({ allowed: z.boolean() });
export type UpdateMcpToolInput = z.infer<typeof updateMcpToolInput>;

// ---------------------------------------------------------------------------
// Knowledge domains (configurable Microsoft 365 product areas)
// ---------------------------------------------------------------------------

export const knowledgeDomainSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  description: z.string(),
  keywords: z.array(z.string()),
  enabled: z.boolean(),
});
export type KnowledgeDomain = z.infer<typeof knowledgeDomainSchema>;

// ---------------------------------------------------------------------------
// Application settings
// ---------------------------------------------------------------------------

export const applicationSettingsSchema = z.object({
  /** Conversations untouched for longer than this are deleted by the worker. `null` keeps them. */
  conversationRetentionDays: z.number().int().min(1).max(3650).nullable(),
  /** Tool execution and research run telemetry retention. */
  researchRunRetentionDays: z.number().int().min(1).max(3650).nullable(),
  auditLogRetentionDays: z.number().int().min(30).max(3650).nullable(),
  /** Redact detected secrets (keys, tokens, connection strings) before content is sent to an AI provider. */
  redactSecretsBeforeAi: z.boolean(),
  defaultProfileKey: z.string(),
  /** Embedding model used for semantic knowledge search. `null` means full-text search only. */
  embeddingModelId: z.uuid().nullable(),
});
export type ApplicationSettings = z.infer<typeof applicationSettingsSchema>;

export const updateApplicationSettingsInput = applicationSettingsSchema.partial();
export type UpdateApplicationSettingsInput = z.infer<typeof updateApplicationSettingsInput>;

// ---------------------------------------------------------------------------
// Audit logs
// ---------------------------------------------------------------------------

export const auditLogSchema = z.object({
  id: z.uuid(),
  actorId: z.uuid().nullable(),
  actorName: z.string().nullable(),
  action: z.string(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  outcome: z.enum(['success', 'failure', 'denied']),
  details: z.record(z.string(), z.unknown()),
  correlationId: z.string().nullable(),
  createdAt: isoDateTime,
});
export type AuditLog = z.infer<typeof auditLogSchema>;

export const auditLogQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  action: z.string().max(100).optional(),
});
export type AuditLogQuery = z.infer<typeof auditLogQuery>;

export const pagedSchema = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), total: z.number().int() });
export type Paged<T> = { items: T[]; total: number };

// ---------------------------------------------------------------------------
// Health / overview
// ---------------------------------------------------------------------------

export const componentHealthSchema = z.object({
  name: z.string(),
  status: z.enum(['ok', 'degraded', 'down', 'not_configured']),
  detail: z.string().nullable(),
  checkedAt: isoDateTime,
});
export type ComponentHealth = z.infer<typeof componentHealthSchema>;

export const overviewSchema = z.object({
  components: z.array(componentHealthSchema),
  /** Platform-wide usage statistics; null for users without the settings:read permission. */
  stats: z
    .object({
      conversations: z.number().int(),
      messages: z.number().int(),
      researchRuns: z.number().int(),
      toolExecutions: z.number().int(),
      failedToolExecutions: z.number().int(),
      citationValidationFailures: z.number().int(),
      averageResponseMs: z.number().nullable(),
      tokensLast30Days: z.object({ input: z.number().int(), output: z.number().int() }),
      estimatedCostLast30Days: z.number().nullable(),
    })
    .nullable(),
  version: z.string(),
  environment: z.string(),
});
export type Overview = z.infer<typeof overviewSchema>;
