import { defineConfig } from '@playwright/test';

const PORT = 4173;

/**
 * D10/X06: `make e2e-web` runs the `e2e` project only — the `*.e2e.test.ts`
 * functional specs that drive real UI flows. The `screenshots` project holds
 * only the README/itch image generators (`*.spec.ts`); it is started explicitly
 * (`--project=screenshots`) because it rewrites files under `docs/`.
 *
 * Functional specs write acceptance screenshots into `Artifacts/*` only when
 * `SIQRAFT_SHOTS=1`; CI never sets it. Flaky runs are never hidden: `retries`
 * stays 0 locally and is at most 1 on CI.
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
    // Bind IPv4 explicitly: `vite preview` listens on `localhost`, which can be
    // IPv6-only on CI, while Playwright probes the IPv4 URL below.
    command: `npm run preview -- --host 127.0.0.1 --port ${String(PORT)}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
