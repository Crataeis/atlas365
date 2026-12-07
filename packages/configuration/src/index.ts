import { readFileSync } from 'node:fs';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const csv = z.string().transform((v) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

export const ENVIRONMENTS = ['local', 'development', 'test', 'staging', 'production'] as const;
export type AtlasEnvironment = (typeof ENVIRONMENTS)[number];

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  ATLAS_ENVIRONMENT: z.enum(ENVIRONMENTS).default('local'),

  API_HOST: z.string().default('0.0.0.0'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  API_PUBLIC_URL: optionalString,
  WEB_ORIGINS: csv.default(['http://localhost:5173']),
  /**
   * Reverse proxies in front of the API. A number trusts that many hops (recommended: the client
   * address cannot be spoofed with X-Forwarded-For); `true` trusts every hop.
   */
  TRUST_PROXY: z
    .union([
      z
        .string()
        .regex(/^\d{1,2}$/)
        .transform(Number),
      bool,
    ])
    .default(false),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  /** Conversation content is never logged unless this is explicitly enabled (non-production only). */
  LOG_CONVERSATION_CONTENT: bool.default(false),

  DATABASE_DRIVER: z.enum(['postgres', 'pglite']).default('postgres'),
  DATABASE_URL: optionalString,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_SSL: bool.default(false),
  /**
   * PEM file with the CA certificate(s) of the database server, for managed databases signed by
   * the cloud provider's own CA. The server certificate is always verified when DATABASE_SSL=true.
   */
  DATABASE_SSL_CA_FILE: optionalString,
  PGLITE_DATA_DIR: z.string().default('.data/pglite'),
  DATABASE_MIGRATE_ON_START: bool.default(true),

  REDIS_URL: optionalString,
  /** PEM file with the CA certificate of a TLS Redis server (`rediss://`) signed by a private CA. */
  REDIS_TLS_CA_FILE: optionalString,
  /** Where original documents are stored: a directory (mounted volume) or S3-compatible storage. */
  STORAGE_DRIVER: z.enum(['filesystem', 's3']).default('filesystem'),
  /** Directory for original documents when STORAGE_DRIVER=filesystem. */
  STORAGE_DIR: z.string().default('.data/storage'),
  /**
   * S3-compatible storage (T Cloud Public OBS, AWS S3, MinIO). Credentials are not Atlas365
   * settings: the AWS SDK reads AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (or its other sources).
   */
  S3_BUCKET: optionalString,
  S3_REGION: optionalString,
  /** Endpoint of an S3-compatible service, e.g. https://obs.eu-de.otc.t-systems.com. */
  S3_ENDPOINT: optionalString,
  S3_FORCE_PATH_STYLE: bool.default(false),
  /** Optional key prefix, e.g. "atlas365/" when the bucket is shared. */
  S3_KEY_PREFIX: optionalString,

  AUTH_MODE: z.enum(['entra', 'development']).default('entra'),
  ENTRA_TENANT_ID: optionalString,
  /** Expected `aud` claim, e.g. api://<api-app-client-id> or the client id itself. */
  ENTRA_API_AUDIENCE: optionalString,
  ENTRA_API_SCOPE: optionalString,
  ENTRA_SPA_CLIENT_ID: optionalString,
  DEV_AUTH_USER_NAME: z.string().default('Local Developer'),
  DEV_AUTH_USER_EMAIL: z.string().default('developer@localhost'),
  DEV_AUTH_ROLES: csv.default(['Administrator']),

  /** Base64-encoded 32-byte key used to encrypt secrets stored in the database (AES-256-GCM). */
  ATLAS_SECRETS_KEY: optionalString,
  /** Hostnames that may resolve to private addresses (internal MCP servers / AI endpoints). */
  OUTBOUND_PRIVATE_HOST_ALLOWLIST: csv.default([]),

  MS_LEARN_MCP_ENDPOINT: z.url().default('https://learn.microsoft.com/api/mcp'),

  /** Optional bootstrap of an Azure OpenAI provider from the environment (first start only). */
  AZURE_OPENAI_ENDPOINT: optionalString,
  AZURE_OPENAI_API_KEY: optionalString,
  AZURE_OPENAI_AUTH: z.enum(['api-key', 'entra-id']).default('api-key'),
  AZURE_OPENAI_DEPLOYMENT: optionalString,
  AZURE_OPENAI_DATA_PROCESSING_APPROVED: bool.default(false),

  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(120),
  CHAT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(20),

  OTEL_EXPORTER_OTLP_ENDPOINT: optionalString,
  OTEL_SERVICE_NAME: optionalString,

  WORKER_MCP_HEALTH_INTERVAL_MINUTES: z.coerce.number().int().min(1).default(15),
  WORKER_RETENTION_INTERVAL_MINUTES: z.coerce.number().int().min(5).default(360),
});

export type RawEnv = z.input<typeof envSchema>;

export interface AtlasConfig {
  nodeEnv: 'development' | 'test' | 'production';
  environment: AtlasEnvironment;
  isProduction: boolean;
  api: {
    host: string;
    port: number;
    publicUrl: string | undefined;
    webOrigins: string[];
    trustProxy: boolean | number;
  };
  logging: { level: string; logConversationContent: boolean };
  database:
    | {
        driver: 'postgres';
        url: string;
        poolMax: number;
        ssl: boolean;
        /** PEM contents of DATABASE_SSL_CA_FILE. */
        sslCa: string | undefined;
        migrateOnStart: boolean;
      }
    | { driver: 'pglite'; dataDir: string; migrateOnStart: boolean };
  redisUrl: string | undefined;
  /** PEM contents of REDIS_TLS_CA_FILE. */
  redisTlsCa: string | undefined;
  storage: StorageConfig;
  auth:
    | {
        mode: 'entra';
        tenantId: string;
        audience: string;
        apiScope: string | undefined;
        spaClientId: string | undefined;
      }
    | {
        mode: 'development';
        userName: string;
        userEmail: string;
        roles: string[];
      };
  secretsKey: string | undefined;
  outbound: { privateHostAllowlist: string[] };
  microsoftLearnMcpEndpoint: string;
  bootstrapAzureOpenAi:
    | {
        endpoint: string;
        apiKey: string | undefined;
        auth: 'api-key' | 'entra-id';
        deployment: string;
        dataProcessingApproved: boolean;
      }
    | undefined;
  rateLimit: { perMinute: number; chatPerMinute: number };
  otel: { endpoint: string | undefined; serviceName: string | undefined };
  worker: { mcpHealthIntervalMinutes: number; retentionIntervalMinutes: number };
}

export class ConfigurationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid configuration:\n - ${issues.join('\n - ')}`);
    this.name = 'ConfigurationError';
  }
}

/** Reads a PEM CA file named by a setting; an unreadable or non-PEM file is a configuration error. */
function readPem(name: string, path: string | undefined, issues: string[]): string | undefined {
  if (!path) return undefined;
  try {
    const pem = readFileSync(path, 'utf8');
    if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
      issues.push(`${name} does not contain a PEM certificate`);
      return undefined;
    }
    return pem;
  } catch (err) {
    issues.push(`${name} cannot be read (${(err as NodeJS.ErrnoException).code ?? 'error'})`);
    return undefined;
  }
}

export type StorageConfig =
  | { driver: 'filesystem'; dir: string }
  | {
      driver: 's3';
      bucket: string;
      region: string;
      endpoint: string | undefined;
      forcePathStyle: boolean;
      keyPrefix: string;
    };

function storageConfig(
  e: {
    STORAGE_DRIVER: 'filesystem' | 's3';
    STORAGE_DIR: string;
    S3_BUCKET?: string;
    S3_REGION?: string;
    S3_ENDPOINT?: string;
    S3_FORCE_PATH_STYLE: boolean;
    S3_KEY_PREFIX?: string;
  },
  isProduction: boolean,
  issues: string[],
): StorageConfig {
  if (e.STORAGE_DRIVER === 'filesystem') return { driver: 'filesystem', dir: e.STORAGE_DIR };
  if (!e.S3_BUCKET) issues.push('S3_BUCKET is required when STORAGE_DRIVER=s3');
  else if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(e.S3_BUCKET))
    issues.push('S3_BUCKET is not a valid bucket name');
  if (!e.S3_REGION) issues.push('S3_REGION is required when STORAGE_DRIVER=s3');
  if (e.S3_ENDPOINT) {
    let url: URL | undefined;
    try {
      url = new URL(e.S3_ENDPOINT);
    } catch {
      issues.push('S3_ENDPOINT must be a URL');
    }
    if (url && url.protocol !== 'https:' && url.protocol !== 'http:')
      issues.push('S3_ENDPOINT must be an http(s) URL');
    else if (url && url.protocol === 'http:' && isProduction)
      issues.push('S3_ENDPOINT must use https in production');
    if (url && (url.username || url.password))
      issues.push('S3_ENDPOINT must not contain credentials');
  }
  let keyPrefix = e.S3_KEY_PREFIX ?? '';
  if (
    keyPrefix &&
    (!/^[A-Za-z0-9/_.-]+$/.test(keyPrefix) || keyPrefix.includes('..') || keyPrefix.startsWith('/'))
  )
    issues.push('S3_KEY_PREFIX may only contain letters, digits, "/", "_", "." and "-"');
  if (keyPrefix && !keyPrefix.endsWith('/')) keyPrefix += '/';
  return {
    driver: 's3',
    bucket: e.S3_BUCKET ?? '',
    region: e.S3_REGION ?? '',
    endpoint: e.S3_ENDPOINT,
    forcePathStyle: e.S3_FORCE_PATH_STYLE,
    keyPrefix,
  };
}

function readTlsFiles(
  e: { DATABASE_SSL: boolean; DATABASE_SSL_CA_FILE?: string; REDIS_TLS_CA_FILE?: string },
  issues: string[],
): { databaseCa: string | undefined; redisCa: string | undefined } {
  if (e.DATABASE_SSL_CA_FILE && !e.DATABASE_SSL) {
    issues.push('DATABASE_SSL_CA_FILE requires DATABASE_SSL=true');
  }
  return {
    databaseCa: readPem('DATABASE_SSL_CA_FILE', e.DATABASE_SSL_CA_FILE, issues),
    redisCa: readPem('REDIS_TLS_CA_FILE', e.REDIS_TLS_CA_FILE, issues),
  };
}

/**
 * Parses and validates process environment variables.
 *
 * Production safety rules enforced here (startup fails if violated):
 *  - development authentication cannot be enabled in production;
 *  - the embedded PGlite database cannot be used in production;
 *  - a secrets encryption key is mandatory in production;
 *  - conversation content logging cannot be enabled in production.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AtlasConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigurationError(
      parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  const e = parsed.data;
  const isProduction = e.NODE_ENV === 'production' || e.ATLAS_ENVIRONMENT === 'production';
  const issues: string[] = [];

  if (isProduction && e.AUTH_MODE === 'development') {
    issues.push(
      'AUTH_MODE=development is not permitted when NODE_ENV or ATLAS_ENVIRONMENT is production',
    );
  }
  if (isProduction && e.DATABASE_DRIVER === 'pglite') {
    issues.push(
      'DATABASE_DRIVER=pglite is a development-only embedded database and is not permitted in production',
    );
  }
  if (isProduction && !e.ATLAS_SECRETS_KEY) {
    issues.push('ATLAS_SECRETS_KEY is required in production');
  }
  if (isProduction && e.LOG_CONVERSATION_CONTENT) {
    issues.push('LOG_CONVERSATION_CONTENT cannot be enabled in production');
  }
  if (e.ATLAS_SECRETS_KEY) {
    const raw = Buffer.from(e.ATLAS_SECRETS_KEY, 'base64');
    if (raw.length !== 32) issues.push('ATLAS_SECRETS_KEY must be a base64-encoded 32-byte key');
  }
  if (e.DATABASE_DRIVER === 'postgres' && !e.DATABASE_URL) {
    issues.push('DATABASE_URL is required when DATABASE_DRIVER=postgres');
  }
  if (e.AUTH_MODE === 'entra' && (!e.ENTRA_TENANT_ID || !e.ENTRA_API_AUDIENCE)) {
    issues.push('ENTRA_TENANT_ID and ENTRA_API_AUDIENCE are required when AUTH_MODE=entra');
  }
  if (e.ENTRA_TENANT_ID && !/^[0-9a-f-]{36}$/i.test(e.ENTRA_TENANT_ID)) {
    issues.push('ENTRA_TENANT_ID must be a tenant GUID');
  }
  const knownRoles = new Set([
    'Administrator',
    'KnowledgeAdministrator',
    'ComplianceAdministrator',
    'Engineer',
    'SecuritySpecialist',
    'Reader',
  ]);
  for (const role of e.DEV_AUTH_ROLES) {
    if (!knownRoles.has(role)) issues.push(`DEV_AUTH_ROLES contains unknown role "${role}"`);
  }
  if (e.AZURE_OPENAI_ENDPOINT && !e.AZURE_OPENAI_DEPLOYMENT) {
    issues.push('AZURE_OPENAI_DEPLOYMENT is required when AZURE_OPENAI_ENDPOINT is set');
  }
  const tls = readTlsFiles(e, issues);
  const storage = storageConfig(e, isProduction, issues);
  if (issues.length > 0) throw new ConfigurationError(issues);

  return {
    nodeEnv: e.NODE_ENV,
    environment: e.ATLAS_ENVIRONMENT,
    isProduction,
    api: {
      host: e.API_HOST,
      port: e.API_PORT,
      publicUrl: e.API_PUBLIC_URL,
      webOrigins: e.WEB_ORIGINS,
      trustProxy: e.TRUST_PROXY,
    },
    logging: { level: e.LOG_LEVEL, logConversationContent: e.LOG_CONVERSATION_CONTENT },
    database:
      e.DATABASE_DRIVER === 'postgres'
        ? {
            driver: 'postgres',
            url: e.DATABASE_URL!,
            poolMax: e.DATABASE_POOL_MAX,
            ssl: e.DATABASE_SSL,
            sslCa: tls.databaseCa,
            migrateOnStart: e.DATABASE_MIGRATE_ON_START,
          }
        : {
            driver: 'pglite',
            dataDir: e.PGLITE_DATA_DIR,
            migrateOnStart: e.DATABASE_MIGRATE_ON_START,
          },
    redisUrl: e.REDIS_URL,
    redisTlsCa: tls.redisCa,
    storage,
    auth:
      e.AUTH_MODE === 'entra'
        ? {
            mode: 'entra',
            tenantId: e.ENTRA_TENANT_ID!,
            audience: e.ENTRA_API_AUDIENCE!,
            apiScope: e.ENTRA_API_SCOPE,
            spaClientId: e.ENTRA_SPA_CLIENT_ID,
          }
        : {
            mode: 'development',
            userName: e.DEV_AUTH_USER_NAME,
            userEmail: e.DEV_AUTH_USER_EMAIL,
            roles: e.DEV_AUTH_ROLES,
          },
    secretsKey: e.ATLAS_SECRETS_KEY,
    outbound: {
      privateHostAllowlist: e.OUTBOUND_PRIVATE_HOST_ALLOWLIST.map((h) => h.toLowerCase()),
    },
    microsoftLearnMcpEndpoint: e.MS_LEARN_MCP_ENDPOINT,
    bootstrapAzureOpenAi:
      e.AZURE_OPENAI_ENDPOINT && e.AZURE_OPENAI_DEPLOYMENT
        ? {
            endpoint: e.AZURE_OPENAI_ENDPOINT,
            apiKey: e.AZURE_OPENAI_API_KEY,
            auth: e.AZURE_OPENAI_AUTH,
            deployment: e.AZURE_OPENAI_DEPLOYMENT,
            dataProcessingApproved: e.AZURE_OPENAI_DATA_PROCESSING_APPROVED,
          }
        : undefined,
    rateLimit: { perMinute: e.RATE_LIMIT_PER_MINUTE, chatPerMinute: e.CHAT_RATE_LIMIT_PER_MINUTE },
    otel: { endpoint: e.OTEL_EXPORTER_OTLP_ENDPOINT, serviceName: e.OTEL_SERVICE_NAME },
    worker: {
      mcpHealthIntervalMinutes: e.WORKER_MCP_HEALTH_INTERVAL_MINUTES,
      retentionIntervalMinutes: e.WORKER_RETENTION_INTERVAL_MINUTES,
    },
  };
}

export interface WorkerConfig {
  isProduction: boolean;
  logLevel: string;
  database: { url: string; ssl: boolean; sslCa: string | undefined };
  redisUrl: string;
  redisTlsCa: string | undefined;
  storage: StorageConfig;
  secretsKey: string | undefined;
  outbound: { privateHostAllowlist: string[] };
  mcpHealthIntervalMinutes: number;
  retentionIntervalMinutes: number;
}

/** Configuration subset for the background worker (no HTTP or authentication settings). */
export function loadWorkerConfig(
  env: Record<string, string | undefined> = process.env,
): WorkerConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigurationError(
      parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  const e = parsed.data;
  const isProduction = e.NODE_ENV === 'production' || e.ATLAS_ENVIRONMENT === 'production';
  const issues: string[] = [];
  if (!e.REDIS_URL) issues.push('REDIS_URL is required for the worker');
  if (e.DATABASE_DRIVER === 'pglite')
    issues.push('The worker requires PostgreSQL (DATABASE_DRIVER=postgres)');
  if (!e.DATABASE_URL) issues.push('DATABASE_URL is required');
  if (isProduction && !e.ATLAS_SECRETS_KEY)
    issues.push('ATLAS_SECRETS_KEY is required in production');
  const tls = readTlsFiles(e, issues);
  const storage = storageConfig(e, isProduction, issues);
  if (issues.length > 0) throw new ConfigurationError(issues);
  return {
    isProduction,
    logLevel: e.LOG_LEVEL,
    database: { url: e.DATABASE_URL!, ssl: e.DATABASE_SSL, sslCa: tls.databaseCa },
    redisUrl: e.REDIS_URL!,
    redisTlsCa: tls.redisCa,
    storage,
    secretsKey: e.ATLAS_SECRETS_KEY,
    outbound: {
      privateHostAllowlist: e.OUTBOUND_PRIVATE_HOST_ALLOWLIST.map((h) => h.toLowerCase()),
    },
    mcpHealthIntervalMinutes: e.WORKER_MCP_HEALTH_INTERVAL_MINUTES,
    retentionIntervalMinutes: e.WORKER_RETENTION_INTERVAL_MINUTES,
  };
}

/**
 * ioredis options for a TLS Redis server signed by a private CA (REDIS_TLS_CA_FILE). Use with a
 * `rediss://` URL; certificate and host name verification stay enabled.
 */
export function redisTlsOptions(ca: string | undefined): { tls?: { ca: string } } {
  return ca ? { tls: { ca } } : {};
}
