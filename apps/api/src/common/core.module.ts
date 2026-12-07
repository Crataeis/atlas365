import {
  Global,
  Inject,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Logger } from 'pino';
import type { AtlasConfig } from '@atlas365/configuration';
import { createDatabase, seedReferenceData, type DatabaseHandle } from '@atlas365/database';
import { McpConnectionPool } from '@atlas365/mcp-client';
import type { FetchLike, OutboundPolicy } from '@atlas365/security';
import { SecretsService } from './secrets.service.js';
import {
  AI_FETCH_OVERRIDE,
  ATLAS_CONFIG,
  DATABASE,
  LOGGER,
  MCP_FETCH_OVERRIDE,
  MCP_POOL,
  OUTBOUND_POLICY,
} from './tokens.js';

export interface CoreModuleOptions {
  config: AtlasConfig;
  logger: Logger;
  /** Pre-created database handle (tests). When omitted, one is created from configuration. */
  database?: DatabaseHandle;
  /** Test doubles for outbound HTTP (MCP servers / AI providers). Never set in production. */
  mcpFetch?: FetchLike;
  aiFetch?: FetchLike;
}

class ShutdownHooks implements OnApplicationShutdown {
  constructor(
    @Inject(DATABASE) private readonly db: DatabaseHandle,
    @Inject(MCP_POOL) private readonly pool: McpConnectionPool,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.closeAll();
    await this.db.close();
  }
}

@Global()
@Module({})
export class CoreModule {
  static forRoot(options: CoreModuleOptions): DynamicModule {
    const { config, logger } = options;
    const policy: OutboundPolicy = { privateHostAllowlist: config.outbound.privateHostAllowlist };
    return {
      module: CoreModule,
      providers: [
        { provide: ATLAS_CONFIG, useValue: config },
        { provide: LOGGER, useValue: logger },
        { provide: OUTBOUND_POLICY, useValue: policy },
        { provide: MCP_FETCH_OVERRIDE, useValue: options.mcpFetch ?? null },
        { provide: AI_FETCH_OVERRIDE, useValue: options.aiFetch ?? null },
        {
          provide: DATABASE,
          useFactory: async (): Promise<DatabaseHandle> => {
            const handle =
              options.database ??
              (await createDatabase(
                config.database.driver === 'postgres'
                  ? {
                      driver: 'postgres',
                      url: config.database.url,
                      poolMax: config.database.poolMax,
                      ssl: config.database.ssl,
                      sslCa: config.database.sslCa,
                    }
                  : { driver: 'pglite', dataDir: config.database.dataDir },
              ));
            if (config.database.migrateOnStart) {
              logger.info({ driver: handle.driver }, 'Applying database migrations');
              await handle.migrate();
            }
            await seedReferenceData(handle.db, {
              microsoftLearnEndpoint: config.microsoftLearnMcpEndpoint,
            });
            return handle;
          },
        },
        {
          provide: MCP_POOL,
          useFactory: () => new McpConnectionPool(policy, 5 * 60_000, options.mcpFetch),
        },
        SecretsService,
        ShutdownHooks,
      ],
      exports: [
        ATLAS_CONFIG,
        LOGGER,
        OUTBOUND_POLICY,
        DATABASE,
        MCP_POOL,
        MCP_FETCH_OVERRIDE,
        AI_FETCH_OVERRIDE,
        SecretsService,
      ],
    };
  }
}
