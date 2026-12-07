// Removes build output (dist folders and TypeScript build info).
import { rmSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
for (const group of ['packages', 'apps']) {
  for (const name of readdirSync(resolve(root, group))) {
    const dist = resolve(root, group, name, 'dist');
    if (existsSync(dist)) rmSync(dist, { recursive: true, force: true });
  }
}
console.log('Build output removed.');
