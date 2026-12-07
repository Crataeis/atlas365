import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import * as schema from './schema.js';

export type Schema = typeof schema;

/**
 * Canonical database type used by the application. Both drivers share the Drizzle PostgreSQL
 * query builder; the PGlite database is exposed through the same type.
 */
export type AtlasDatabase = NodePgDatabase<Schema>;

export type DatabaseOptions =
  | {
      driver: 'postgres';
      url: string;
      poolMax?: number;
      ssl?: boolean;
      /** PEM CA certificate(s) for servers signed by a private CA; verification stays on. */
      sslCa?: string | undefined;
    }
  | { driver: 'pglite'; dataDir?: string | undefined };

export interface DatabaseHandle {
  db: AtlasDatabase;
  driver: 'postgres' | 'pglite';
  ping(): Promise<void>;
  migrate(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Database options from environment variables, for the command-line tools (migrations, key
 * rotation) that run without the full application configuration.
 */
export function databaseOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): DatabaseOptions {
  const driver = (env.DATABASE_DRIVER ?? 'postgres') as 'postgres' | 'pglite';
  if (driver === 'pglite') return { driver, dataDir: env.PGLITE_DATA_DIR ?? '.data/pglite' };
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  return {
    driver,
    url: env.DATABASE_URL,
    ssl: env.DATABASE_SSL === 'true',
    sslCa: env.DATABASE_SSL_CA_FILE ? readFileSync(env.DATABASE_SSL_CA_FILE, 'utf8') : undefined,
  };
}

export const MIGRATIONS_FOLDER = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');

/**
 * Creates a database handle.
 *  - `postgres`: production driver (node-postgres pool).
 *  - `pglite`: embedded PostgreSQL (WASM) with pgvector for local development and tests.
 *    Pass `dataDir: undefined` for an in-memory database. Never permitted in production
 *    (enforced by @atlas365/configuration).
 */
export async function createDatabase(options: DatabaseOptions): Promise<DatabaseHandle> {
  if (options.driver === 'postgres') {
    const pool = new pg.Pool({
      connectionString: options.url,
      max: options.poolMax ?? 10,
      ssl: options.ssl
        ? { rejectUnauthorized: true, ...(options.sslCa ? { ca: options.sslCa } : {}) }
        : undefined,
      application_name: 'atlas365',
    });
    const db = drizzlePg(pool, { schema, casing: 'snake_case' });
    return {
      db,
      driver: 'postgres',
      ping: async () => {
        await pool.query('select 1');
      },
      migrate: () => migratePg(db, { migrationsFolder: MIGRATIONS_FOLDER }),
      close: () => pool.end(),
    };
  }

  const { PGlite } = await import('@electric-sql/pglite');
  const { vector } = await import('@electric-sql/pglite-pgvector');
  if (options.dataDir) mkdirSync(options.dataDir, { recursive: true });
  const client = await PGlite.create({
    ...(options.dataDir ? { dataDir: options.dataDir } : {}),
    extensions: { vector },
  });
  const db: PgliteDatabase<Schema> = drizzlePglite(client, { schema, casing: 'snake_case' });
  return {
    db: db as unknown as AtlasDatabase,
    driver: 'pglite',
    ping: async () => {
      await client.query('select 1');
    },
    migrate: () => migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER }),
    close: () => client.close(),
  };
}
