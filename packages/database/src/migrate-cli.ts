/**
 * Applies pending migrations and seeds reference data. Used by `npm run db:migrate`
 * and by the container entrypoint when DATABASE_MIGRATE_ON_START is disabled for the API.
 */
import { createDatabase, databaseOptionsFromEnv } from './client.js';
import { seedReferenceData } from './seed.js';

const driver = (process.env.DATABASE_DRIVER ?? 'postgres') as 'postgres' | 'pglite';
if (driver === 'postgres' && !process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const handle = await createDatabase(databaseOptionsFromEnv());
try {
  await handle.migrate();
  await seedReferenceData(handle.db, {
    microsoftLearnEndpoint:
      process.env.MS_LEARN_MCP_ENDPOINT ?? 'https://learn.microsoft.com/api/mcp',
  });
  console.log(`Migrations applied (${driver}).`);
} finally {
  await handle.close();
}
