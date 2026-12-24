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
        lines: 51,
        branches: 43,
        functions: 54,
        statements: 49,
      },
    },
  },
});
