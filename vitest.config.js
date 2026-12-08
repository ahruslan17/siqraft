import { readFileSync } from 'node:fs';

import { defineConfig } from 'vitest/config';

// INV-R1: tests see the same build-time version and commit the Vite build gets.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_COMMIT__: JSON.stringify(process.env['SIQRAFT_COMMIT'] ?? ''),
  },
  test: {
    include: [
      '{packages,apps}/**/src/**/*.test.{ts,tsx}',
      'packages/server/test-agent/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', '**/coverage/**'],
  },
});
