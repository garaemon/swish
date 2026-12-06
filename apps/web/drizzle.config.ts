import { defineConfig } from 'drizzle-kit';

// drizzle-kit only generates SQL files here. wrangler applies them, so the
// output directory must match `migrations_dir` in wrangler.jsonc.
export default defineConfig({
  dialect: 'sqlite',
  schema: './lib/db/schema.ts',
  out: './drizzle/migrations',
});
