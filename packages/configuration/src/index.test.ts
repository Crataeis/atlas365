import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigurationError, loadConfig, loadWorkerConfig, redisTlsOptions } from './index.js';

const KEY = Buffer.alloc(32, 7).toString('base64');
const base = { DATABASE_URL: 'postgres://u:p@localhost/db', AUTH_MODE: 'development' };

describe('loadConfig', () => {
  it('loads a local development configuration with defaults', () => {
    const c = loadConfig({ ...base });
    expect(c.auth.mode).toBe('development');
    expect(c.isProduction).toBe(false);
    expect(c.microsoftLearnMcpEndpoint).toBe('https://learn.microsoft.com/api/mcp');
    expect(c.database.driver).toBe('postgres');
  });

  it('makes development authentication impossible in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', ATLAS_SECRETS_KEY: KEY })).toThrow(
      /AUTH_MODE=development is not permitted/,
    );
    expect(() =>
      loadConfig({ ...base, ATLAS_ENVIRONMENT: 'production', ATLAS_SECRETS_KEY: KEY }),
    ).toThrow(ConfigurationError);
  });

  it('requires a secrets key and a real database in production', () => {
    const prod = {
      NODE_ENV: 'production',
      AUTH_MODE: 'entra',
      ENTRA_TENANT_ID: '11111111-2222-3333-4444-555555555555',
      ENTRA_API_AUDIENCE: 'api://atlas',
      DATABASE_URL: 'postgres://x',
    };
    expect(() => loadConfig(prod)).toThrow(/ATLAS_SECRETS_KEY is required/);
    expect(() =>
      loadConfig({ ...prod, ATLAS_SECRETS_KEY: KEY, DATABASE_DRIVER: 'pglite' }),
    ).toThrow(/pglite/);
    expect(() =>
      loadConfig({ ...prod, ATLAS_SECRETS_KEY: KEY, LOG_CONVERSATION_CONTENT: 'true' }),
    ).toThrow(/LOG_CONVERSATION_CONTENT/);
    expect(loadConfig({ ...prod, ATLAS_SECRETS_KEY: KEY }).isProduction).toBe(true);
  });

  it('validates Entra settings, key length and roles', () => {
    expect(() => loadConfig({ DATABASE_URL: 'x', AUTH_MODE: 'entra' })).toThrow(/ENTRA_TENANT_ID/);
    expect(() => loadConfig({ ...base, ATLAS_SECRETS_KEY: 'c2hvcnQ=' })).toThrow(/32-byte/);
    expect(() => loadConfig({ ...base, DEV_AUTH_ROLES: 'Administrator,God' })).toThrow(
      /unknown role "God"/,
    );
    expect(() =>
      loadConfig({ ...base, AZURE_OPENAI_ENDPOINT: 'https://x.openai.azure.com' }),
    ).toThrow(/AZURE_OPENAI_DEPLOYMENT/);
  });

  it('parses the outbound allowlist in lower case', () => {
    expect(
      loadConfig({ ...base, OUTBOUND_PRIVATE_HOST_ALLOWLIST: 'MCP.Internal, 10.0.0.5' }).outbound
        .privateHostAllowlist,
    ).toEqual(['mcp.internal', '10.0.0.5']);
  });

  it('reads private CA files for PostgreSQL and Redis and rejects unusable ones', () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-ca-'));
    const pem = ['-----BEGIN CERTIFICATE-----', 'MIIB', '-----END CERTIFICATE-----', ''].join('\n');
    writeFileSync(join(dir, 'ca.pem'), pem);
    writeFileSync(join(dir, 'not-a-cert.txt'), 'hello');
    const c = loadConfig({
      ...base,
      DATABASE_SSL: 'true',
      DATABASE_SSL_CA_FILE: join(dir, 'ca.pem'),
      REDIS_TLS_CA_FILE: join(dir, 'ca.pem'),
    });
    expect(c.database.driver === 'postgres' && c.database.sslCa).toBe(pem);
    expect(c.redisTlsCa).toBe(pem);
    expect(redisTlsOptions(c.redisTlsCa)).toEqual({ tls: { ca: pem } });
    expect(redisTlsOptions(undefined)).toEqual({});
    expect(() =>
      loadConfig({ ...base, DATABASE_SSL: 'true', DATABASE_SSL_CA_FILE: join(dir, 'missing.pem') }),
    ).toThrow(/DATABASE_SSL_CA_FILE cannot be read/);
    expect(() => loadConfig({ ...base, REDIS_TLS_CA_FILE: join(dir, 'not-a-cert.txt') })).toThrow(
      /does not contain a PEM certificate/,
    );
    // A CA without TLS would silently connect unencrypted.
    expect(() => loadConfig({ ...base, DATABASE_SSL_CA_FILE: join(dir, 'ca.pem') })).toThrow(
      /requires DATABASE_SSL=true/,
    );
    const w = loadWorkerConfig({
      REDIS_URL: 'rediss://r:6379',
      DATABASE_URL: 'postgres://x',
      DATABASE_SSL: 'true',
      DATABASE_SSL_CA_FILE: join(dir, 'ca.pem'),
      REDIS_TLS_CA_FILE: join(dir, 'ca.pem'),
    });
    expect([w.database.sslCa, w.redisTlsCa]).toEqual([pem, pem]);
  });

  it('accepts a proxy hop count or a boolean for TRUST_PROXY', () => {
    expect(loadConfig({ ...base }).api.trustProxy).toBe(false);
    expect(loadConfig({ ...base, TRUST_PROXY: '3' }).api.trustProxy).toBe(3);
    expect(loadConfig({ ...base, TRUST_PROXY: 'true' }).api.trustProxy).toBe(true);
    expect(() => loadConfig({ ...base, TRUST_PROXY: 'all' })).toThrow(ConfigurationError);
  });

  it('configures filesystem or S3-compatible document storage', () => {
    expect(loadConfig({ ...base }).storage).toEqual({ driver: 'filesystem', dir: '.data/storage' });

    const s3 = {
      ...base,
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'atlas365-documents-x1',
      S3_REGION: 'eu-de',
      S3_ENDPOINT: 'https://obs.eu-de.otc.t-systems.com',
      S3_KEY_PREFIX: 'atlas365',
    };
    expect(loadConfig(s3).storage).toEqual({
      driver: 's3',
      bucket: 'atlas365-documents-x1',
      region: 'eu-de',
      endpoint: 'https://obs.eu-de.otc.t-systems.com',
      forcePathStyle: false,
      keyPrefix: 'atlas365/',
    });
    expect(
      loadWorkerConfig({ ...s3, REDIS_URL: 'redis://r', DATABASE_URL: 'postgres://x' }).storage
        .driver,
    ).toBe('s3');

    expect(() => loadConfig({ ...base, STORAGE_DRIVER: 's3' })).toThrow(
      /S3_BUCKET is required[\s\S]*S3_REGION is required/,
    );
    expect(() => loadConfig({ ...s3, S3_BUCKET: 'Bad_Bucket' })).toThrow(/not a valid bucket/);
    expect(() => loadConfig({ ...s3, S3_KEY_PREFIX: '../x' })).toThrow(/S3_KEY_PREFIX/);
    expect(() => loadConfig({ ...s3, S3_ENDPOINT: 'https://ak:sk@obs.example' })).toThrow(
      /must not contain credentials/,
    );
    expect(() => loadConfig({ ...s3, S3_ENDPOINT: 'ftp://obs.example' })).toThrow(/http\(s\)/);
    // Plain HTTP only outside production (e.g. a local MinIO).
    expect(loadConfig({ ...s3, S3_ENDPOINT: 'http://localhost:9000' }).storage.driver).toBe('s3');
    expect(() =>
      loadConfig({
        ...s3,
        S3_ENDPOINT: 'http://localhost:9000',
        AUTH_MODE: 'entra',
        ENTRA_TENANT_ID: '00000000-0000-0000-0000-000000000000',
        ENTRA_API_AUDIENCE: 'api://x',
        NODE_ENV: 'production',
        ATLAS_SECRETS_KEY: Buffer.alloc(32).toString('base64'),
      }),
    ).toThrow(/must use https in production/);
  });
});

describe('loadWorkerConfig', () => {
  it('requires Redis and PostgreSQL', () => {
    expect(() => loadWorkerConfig({ DATABASE_URL: 'postgres://x' })).toThrow(/REDIS_URL/);
    expect(() => loadWorkerConfig({ REDIS_URL: 'redis://r', DATABASE_DRIVER: 'pglite' })).toThrow(
      /PostgreSQL/,
    );
    expect(
      loadWorkerConfig({ REDIS_URL: 'redis://r', DATABASE_URL: 'postgres://x' }).redisUrl,
    ).toBe('redis://r');
  });
});
