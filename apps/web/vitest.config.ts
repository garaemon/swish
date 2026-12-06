// Unit-test config. No network access: the only database is an in-memory
// D1 on local workerd (see __tests__/helpers/d1.ts). Integration tests under
// __tests__/integration need the Supabase stack and run with
// vitest.integration.config.ts instead.
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
      // `server-only` throws at import time outside a Server Component. The
      // build-time guarantee is preserved by next build; under vitest the
      // marker is replaced with a no-op so tests can exercise server modules
      // directly.
      'server-only': path.resolve(__dirname, '__tests__/helpers/server-only-stub.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['__tests__/**/*.test.ts', '__tests__/**/*.test.tsx'],
    exclude: ['__tests__/**/integration/**'],
    globals: false,
  },
});
