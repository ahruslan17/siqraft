import { readFileSync } from 'node:fs';

import { defineConfig } from 'vitest/config';

// INV-R1: tests see the same build-time version and commit the Vite build gets.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// X43: the Windows CI runner is slow enough that real-FS/process tests hit the
// vitest defaults by accident. Raise both timeouts there only; elsewhere keep
// the vitest defaults (5 000 / 10 000).
const WINDOWS_TIMEOUTS =
  process.platform === 'win32' ? { testTimeout: 20_000, hookTimeout: 20_000 } : {};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_COMMIT__: JSON.stringify(process.env['SIQRAFT_COMMIT'] ?? ''),
  },
  test: {
    ...WINDOWS_TIMEOUTS,
    include: [
      '{packages,apps}/**/src/**/*.test.{ts,tsx}',
      'packages/server/test-agent/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', '**/coverage/**'],
  },
});
