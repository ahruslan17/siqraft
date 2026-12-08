import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The build is served by `siqraft serve` and from a file path inside Electron,
// so assets must be relative. `dist/` is the directory S03 serves.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
