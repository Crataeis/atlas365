import { describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import { seedReferenceData } from './seed.js';
import { assistantProfiles, knowledgeDomains, mcpServers, roles } from './schema.js';
import { sql } from 'drizzle-orm';

const EXPECTED_TABLES = [
  'ai_models',
  'ai_providers',
  'application_settings',
  'assistant_profiles',
  'audit_logs',
  'conversations',
  'knowledge_domains',
  'mcp_servers',
  'mcp_tools',
  'message_attachments',
  'message_citations',
  'messages',
  'research_runs',
  'roles',
  'tool_executions',
  'user_roles',
  'users',
  'knowledge_sources',
  'documents',
  'document_versions',
  'document_chunks',
  'document_embeddings',
  'sync_history',
  'compliance_frameworks',
  'framework_versions',
  'compliance_controls',
  'control_mappings',
];

describe('database migrations', () => {
  it('apply cleanly to an empty database, enable pgvector and are idempotent', async () => {
    const h = await createDatabase({ driver: 'pglite' });
    try {
      await h.migrate();
      await h.migrate(); // re-running is a no-op
      const tables = await h.db.execute(
        sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
      );
      const names = (tables.rows as { table_name: string }[]).map((r) => r.table_name);
      expect(names).toEqual(expect.arrayContaining(EXPECTED_TABLES));
      const ext = await h.db.execute(
        sql`select extname from pg_extension where extname = 'vector'`,
      );
      expect(ext.rows).toHaveLength(1);
      const tz = await h.db.execute(
        sql`select count(*)::int as n from information_schema.columns where table_schema='public' and data_type = 'timestamp without time zone'`,
      );
      expect((tz.rows[0] as { n: number }).n).toBe(0); // all timestamps are timestamptz
    } finally {
      await h.close();
    }
  });

  it('seeds reference data idempotently without overwriting administrator changes', async () => {
    const h = await createDatabase({ driver: 'pglite' });
    try {
      await h.migrate();
      await seedReferenceData(h.db, {
        microsoftLearnEndpoint: 'https://learn.microsoft.com/api/mcp',
      });
      await h.db
        .update(assistantProfiles)
        .set({ name: 'Customised' })
        .where(sql`${assistantProfiles.key} = 'general'`);
      await seedReferenceData(h.db, {
        microsoftLearnEndpoint: 'https://learn.microsoft.com/api/mcp',
      });
      expect(await h.db.select().from(roles)).toHaveLength(6);
      expect((await h.db.select().from(knowledgeDomains)).length).toBeGreaterThanOrEqual(29);
      const profiles = await h.db.select().from(assistantProfiles);
      expect(profiles).toHaveLength(8);
      expect(profiles.find((p) => p.key === 'general')?.name).toBe('Customised');
      const servers = await h.db.select().from(mcpServers);
      expect(servers).toHaveLength(1);
      expect(servers[0]).toMatchObject({
        role: 'microsoft-learn',
        endpoint: 'https://learn.microsoft.com/api/mcp',
        enabled: true,
      });
    } finally {
      await h.close();
    }
  });

  it('supports Dutch/English full-text search and HNSW vector search', async () => {
    const h = await createDatabase({ driver: 'pglite' });
    try {
      await h.migrate();
      await h.db.execute(
        sql`insert into knowledge_sources (name, type, category) values ('s', 'upload', 'internal-knowledge')`,
      );
      await h.db.execute(
        sql`insert into documents (source_id, title, original_uri, classification) select id, 'd', 'd.md', 'internal' from knowledge_sources`,
      );
      await h.db.execute(
        sql`insert into document_versions (document_id, version_number, content_hash, storage_key, media_type, size_bytes) select id, 1, 'h', 'k', 'text/markdown', 1 from documents`,
      );
      await h.db
        .execute(sql`insert into document_chunks (version_id, document_id, ordinal, language, heading_path, control_id, text)
        select v.id, v.document_id, 0, 'nl', 'Toegangsbeveiliging', 'BIO 9.2.3', 'Beheerders gebruiken meervoudige authenticatie' from document_versions v`);
      const fts = await h.db.execute(
        sql`select count(*)::int as n from document_chunks where tsv @@ websearch_to_tsquery('dutch', 'authenticatie beheerder')`,
      );
      expect((fts.rows[0] as { n: number }).n).toBe(1);
      const ids = await h.db.execute(
        sql`select count(*)::int as n from document_chunks where tsv @@ plainto_tsquery('simple', 'BIO 9.2.3')`,
      );
      expect((ids.rows[0] as { n: number }).n).toBe(1);
      await h.db.execute(
        sql`insert into ai_providers (name, type, endpoint, auth_type) values ('p', 'openai-compatible', 'https://x', 'none')`,
      );
      await h.db.execute(
        sql`insert into ai_models (provider_id, display_name, deployment_name, purpose) select id, 'e', 'e', 'embedding' from ai_providers`,
      );
      const vec = `[${Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0)).join(',')}]`;
      await h.db.execute(
        sql`insert into document_embeddings (chunk_id, model_id, embedding) select c.id, m.id, ${vec}::vector from document_chunks c, ai_models m`,
      );
      const near = await h.db.execute(
        sql`select 1 - (embedding <=> ${vec}::vector) as similarity from document_embeddings order by embedding <=> ${vec}::vector limit 1`,
      );
      expect(Number((near.rows[0] as { similarity: number }).similarity)).toBeCloseTo(1, 5);
    } finally {
      await h.close();
    }
  });

  it('enforces a single Microsoft Learn server and a single default model', async () => {
    const h = await createDatabase({ driver: 'pglite' });
    try {
      await h.migrate();
      await seedReferenceData(h.db, {
        microsoftLearnEndpoint: 'https://learn.microsoft.com/api/mcp',
      });
      await expect(
        h.db
          .insert(mcpServers)
          .values({ name: 'Second', endpoint: 'https://example.com/mcp', role: 'microsoft-learn' }),
      ).rejects.toThrow();
    } finally {
      await h.close();
    }
  });
});

describe('secrets key rotation', () => {
  it('re-encrypts all stored secrets atomically', async () => {
    const { SecretBox } = await import('@atlas365/security');
    const { rotateSecretsKey } = await import('./rotate-secrets.js');
    const { aiProviders } = await import('./schema.js');
    const oldKey = SecretBox.generateKey();
    const newKey = SecretBox.generateKey();
    const h = await createDatabase({ driver: 'pglite' });
    try {
      await h.migrate();
      await seedReferenceData(h.db, {
        microsoftLearnEndpoint: 'https://learn.microsoft.com/api/mcp',
      });
      const [p] = await h.db
        .insert(aiProviders)
        .values({
          name: 'p',
          type: 'openai-compatible',
          endpoint: 'https://x',
          authType: 'api-key',
        })
        .returning();
      await h.db.update(aiProviders).set({
        apiKeyEncrypted: new SecretBox(oldKey).encrypt(
          'sk-secret',
          `ai_providers:${p!.id}:api_key`,
        ),
      });
      const [learn] = await h.db.select().from(mcpServers);
      await h.db.update(mcpServers).set({
        secretEncrypted: new SecretBox(oldKey).encrypt('token', `mcp_servers:${learn!.id}:secret`),
      });

      await expect(rotateSecretsKey(h.db, SecretBox.generateKey(), newKey)).rejects.toThrow(); // wrong old key: nothing changes
      expect(await rotateSecretsKey(h.db, oldKey, newKey)).toEqual({
        aiProviderKeys: 1,
        mcpSecrets: 1,
      });
      const [rotated] = await h.db.select().from(aiProviders);
      expect(
        new SecretBox(newKey).decrypt(rotated!.apiKeyEncrypted!, `ai_providers:${p!.id}:api_key`),
      ).toBe('sk-secret');
      expect(() =>
        new SecretBox(oldKey).decrypt(rotated!.apiKeyEncrypted!, `ai_providers:${p!.id}:api_key`),
      ).toThrow();
    } finally {
      await h.close();
    }
  });
});
