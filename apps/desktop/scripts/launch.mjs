import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, '..');
const MAIN = join(APP_ROOT, 'dist/main.js');
const require = createRequire(import.meta.url);
const electron = require('electron');
const sandboxHelper = join(dirname(electron), 'chrome-sandbox');

/** Chromium needs either user namespaces or a root-owned SUID sandbox helper. */
function hasUsableSandbox() {
  try {
    const info = statSync(sandboxHelper);
    return info.uid === 0 && (info.mode & 0o4000) !== 0;
  } catch {
    return false;
  }
}

// P02 installs the SUID helper. Until then a development checkout cannot start
// the Chromium sandbox, so the launcher opts out instead of aborting.
const args = [...(hasUsableSandbox() ? [] : ['--no-sandbox']), MAIN, ...process.argv.slice(2)];
const child = spawn(electron, args, { stdio: 'inherit', env: process.env });

child.on('error', (error) => {
  console.error('Could not start Electron:', error);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal !== null) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
