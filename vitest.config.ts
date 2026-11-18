import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@validador/core': src('./packages/core/src/index.ts'),
      '@validador/checks': src('./packages/checks/src/index.ts'),
      '@validador/packs': src('./packages/packs/src/index.ts'),
      '@validador/desempenho': src('./packages/desempenho/src/index.ts'),
      '@validador/diagnostico': src('./packages/diagnostico/src/index.ts'),
      '@validador/fixture-site': src('./fixtures/site/src/index.ts'),
    },
  },
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'apps/*/test/**/*.test.ts',
      'fixtures/site/test/**/*.test.ts',
    ],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
