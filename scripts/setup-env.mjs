// Creates .env from .env.example and fills in generated secrets. Never overwrites an existing .env.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const target = resolve(root, '.env');
if (existsSync(target)) {
  console.log('.env already exists — left unchanged.');
  process.exit(0);
}
let env = readFileSync(resolve(root, '.env.example'), 'utf8');
env = env
  .replace(/^ATLAS_SECRETS_KEY=$/m, `ATLAS_SECRETS_KEY=${randomBytes(32).toString('base64')}`)
  .replace(/^POSTGRES_PASSWORD=$/m, `POSTGRES_PASSWORD=${randomBytes(24).toString('base64url')}`);
writeFileSync(target, env, { mode: 0o600 });
console.log('Created .env with generated ATLAS_SECRETS_KEY and POSTGRES_PASSWORD.');
