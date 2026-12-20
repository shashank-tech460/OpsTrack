import { defineConfig } from '@playwright/test';
import { resolve } from 'node:path';

const githubActions = process.env.GITHUB_ACTIONS === 'true';

export default defineConfig({
  testDir: '.',
  outputDir: resolve(import.meta.dirname, '../../test-results/e2e'),
  workers: 1,
  reporter: githubActions ? [['list'], ['github']] : 'list',
  globalTimeout: githubActions ? 8 * 60_000 : 0,
  use: {
    browserName: 'chromium',
    channel:
      process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chromium'),
    screenshot: githubActions ? 'only-on-failure' : 'off',
    trace: 'off',
  },
});
