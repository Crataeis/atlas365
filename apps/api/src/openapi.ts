/** Writes the OpenAPI document to docs/api/openapi.json without starting the HTTP server. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig } from '@atlas365/configuration';
import { createDatabase } from '@atlas365/database';
import { buildOpenApiDocument, createApp } from './bootstrap.js';
import { createLogger } from './common/logger.js';

const config = loadConfig({
  ...process.env,
  NODE_ENV: 'development',
  ATLAS_ENVIRONMENT: 'local',
  AUTH_MODE: 'development',
  DATABASE_DRIVER: 'pglite',
});
const logger = createLogger('warn');
const database = await createDatabase({ driver: 'pglite' });
const app = await createApp({ config, logger, database, httpLogging: false });
await app.init();
const doc = buildOpenApiDocument(app);
const out = resolve(process.cwd(), process.argv[2] ?? '../../docs/api/openapi.json');
mkdirSync(resolve(out, '..'), { recursive: true });
writeFileSync(out, JSON.stringify(doc, null, 2));
await app.close();
console.log(`OpenAPI document written to ${out}`);
