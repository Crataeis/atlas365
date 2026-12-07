import { defineConfig } from 'drizzle-kit';

// Used by `npm run db:generate` to produce SQL migrations from src/schema.ts.
// Migrations are committed and applied at runtime by the API (or `npm run db:migrate`).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
  strict: true,
  verbose: true,
});
