import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import rootPackage from '../../package.json' with { type: 'json' };

// INV-R1: the web build shows the version of the root package, and the commit is
// whatever the release pipeline passes in `SIQRAFT_COMMIT` (empty when absent).
const APP_VERSION = rootPackage.version;
const APP_COMMIT = process.env['SIQRAFT_COMMIT'] ?? '';

// The build is served by `siqraft serve` and from a file path inside Electron,
// so assets must be relative. `dist/` is the directory S03 serves.
export default defineConfig({
  plugins: [react()],
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_COMMIT__: JSON.stringify(APP_COMMIT),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
