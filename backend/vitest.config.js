import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'tests/**/*.{test,spec}.{js,mjs,cjs,ts}',
      'tests/*.{test,spec}.{js,mjs,cjs,ts}',
    ],
    exclude: ['node_modules', 'dist', 'scripts'],
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: './coverage',
      exclude: ['node_modules', 'dist', 'scripts', 'tests', 'types'],
      thresholds: {
        lines: 46,
        branches: 39,
        functions: 50,
        statements: 45,
      },
    },
  },
});
