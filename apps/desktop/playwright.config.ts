import { defineConfig } from '@playwright/test';

/**
 * Chromium cannot use its sandbox on CI and on hosts without user namespaces,
 * so the packaged Electron app is started with `--no-sandbox` from the e2e
 * harness. Production launches never add the flag.
 */
export const E2E_ELECTRON_ARGS = ['--no-sandbox'] as const;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results/playwright',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  use: {
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  },
});
