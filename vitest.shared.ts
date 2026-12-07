import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

/**
 * Maps every workspace package (@atlas365/<name>) to its TypeScript source so tests never depend on
 * stale build output. Aliases are used instead of export conditions because custom conditions
 * would also apply to CommonJS dependencies (e.g. `pg`) and change how they resolve.
 */
export const workspaceAliases = readdirSync(resolve(root, 'packages')).map((name) => ({
  find: new RegExp(`^@atlas365/${name}$`),
  replacement: resolve(root, 'packages', name, 'src', 'index.ts'),
}));
