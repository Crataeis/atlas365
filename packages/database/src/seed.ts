import { eq } from 'drizzle-orm';
import type { AtlasDatabase } from './client.js';
import {
  applicationSettings,
  assistantProfiles,
  intelligenceSources,
  knowledgeDomains,
  mcpServers,
  roles,
} from './schema.js';
import {
  ASSISTANT_PROFILE_SEED,
  APPLICATION_SETTINGS_KEY,
  DEFAULT_APPLICATION_SETTINGS,
  INTELLIGENCE_SOURCE_SEED,
  KNOWLEDGE_DOMAIN_SEED,
  MICROSOFT_LEARN_SERVER_NAME,
  ROLE_SEED,
} from './reference-data.js';

export interface SeedOptions {
  microsoftLearnEndpoint: string;
}

/**
 * Inserts reference data that does not yet exist. Existing rows are left untouched so
 * administrator changes survive restarts. Safe to run on every startup.
 */
export async function seedReferenceData(db: AtlasDatabase, options: SeedOptions): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .insert(roles)
      .values([...ROLE_SEED])
      .onConflictDoNothing({ target: roles.key });

    await tx
      .insert(knowledgeDomains)
      .values(
        KNOWLEDGE_DOMAIN_SEED.map((d, i) => ({
          key: d.key,
          name: d.name,
          keywords: d.keywords,
          sortOrder: (i + 1) * 10,
        })),
      )
      .onConflictDoNothing({ target: knowledgeDomains.key });

    await tx
      .insert(assistantProfiles)
      .values(ASSISTANT_PROFILE_SEED.map((p) => ({ ...p, isBuiltIn: true })))
      .onConflictDoNothing({ target: assistantProfiles.key });

    // Settings are stored as one JSON document; missing keys are filled from defaults on read.
    await tx
      .insert(applicationSettings)
      .values({ key: APPLICATION_SETTINGS_KEY, value: DEFAULT_APPLICATION_SETTINGS })
      .onConflictDoNothing();

    await tx
      .insert(intelligenceSources)
      .values(
        INTELLIGENCE_SOURCE_SEED.map((src) => ({
          ...src,
          config: src.config ?? {},
          enabled: false,
        })),
      )
      .onConflictDoNothing({ target: intelligenceSources.key });

    const existingLearn = await tx
      .select({ id: mcpServers.id })
      .from(mcpServers)
      .where(eq(mcpServers.role, 'microsoft-learn'))
      .limit(1);
    if (existingLearn.length === 0) {
      await tx
        .insert(mcpServers)
        .values({
          name: MICROSOFT_LEARN_SERVER_NAME,
          description:
            "Microsoft's official Microsoft Learn MCP server: search and fetch official Microsoft documentation and code samples.",
          endpoint: options.microsoftLearnEndpoint,
          transport: 'streamable-http',
          authType: 'none',
          role: 'microsoft-learn',
          enabled: true,
          timeoutMs: 20_000,
          maxResponseBytes: 2 * 1024 * 1024,
        })
        .onConflictDoNothing();
    }
  });
}
