import { defineConfig } from '@playwright/test';

const PORT = 4173;

/**
 * A09/D10: `make e2e-web` runs the `e2e` project only — the `*.e2e.test.ts`
 * specs that drive real UI flows. The `screenshots` project holds every
 * screenshot-only spec (`*.spec.ts`, including the README/itch captures); it is
 * started explicitly (`--project=screenshots`) because it rewrites files under
 * `docs/` and artifact folders. Flaky runs are never hidden: `retries` stays 0
 * locally and is at most 1 on CI.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env['CI'] === 'true' ? 1 : 0,
  reporter: [['list']],
  outputDir: 'test-results/playwright',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  },
  projects: [
    {
      name: 'e2e',
      testMatch: ['**/*.e2e.test.ts'],
    },
    {
      name: 'screenshots',
      testMatch: ['**/*.spec.ts'],
    },
  ],
  webServer: {
    command: 'npm run preview',
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
