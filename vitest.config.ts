import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['apps/api/test/**/*.test.ts'],
    maxWorkers: 1,
    hookTimeout: 15_000,
  },
});
