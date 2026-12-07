/**
 * Rotates ATLAS_SECRETS_KEY: re-encrypts all stored secrets from ATLAS_SECRETS_KEY_OLD to
 * ATLAS_SECRETS_KEY. Stop the API and worker first, run this once, then start them with the new key.
 *
 *   ATLAS_SECRETS_KEY_OLD=<current> ATLAS_SECRETS_KEY=<new> npm run rotate-secrets -w @atlas365/database
 */
import { createDatabase, databaseOptionsFromEnv } from './client.js';
import { rotateSecretsKey } from './rotate-secrets.js';

const oldKey = process.env.ATLAS_SECRETS_KEY_OLD;
const newKey = process.env.ATLAS_SECRETS_KEY;
if (!oldKey || !newKey) {
  console.error('ATLAS_SECRETS_KEY_OLD (current key) and ATLAS_SECRETS_KEY (new key) are required');
  process.exit(1);
}
const handle = await createDatabase(databaseOptionsFromEnv());
try {
  const result = await rotateSecretsKey(handle.db, oldKey, newKey);
  console.log(
    `Re-encrypted ${result.aiProviderKeys} AI provider key(s) and ${result.mcpSecrets} MCP secret(s).`,
  );
} finally {
  await handle.close();
}
