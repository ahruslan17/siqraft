/**
 * Runs electron-builder for the desktop application (P02, W02).
 *
 * Usage: `node scripts/dist.mjs [--linux|--win] [electron-builder flags...]`.
 * The target defaults to `--linux`; extra flags are forwarded, so `--win --dir`
 * produces the unpacked app for a smoke run without an installer.
 *
 * `electron` is a root devDependency, not a dependency of the staging tree, so
 * the version is passed explicitly instead of being guessed from `build/app`.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, '..');
const REPO_ROOT = resolve(APP_ROOT, '../..');

const TARGETS = new Set(['--linux', '--win']);
const [target = '--linux', ...extra] = process.argv.slice(2);
if (!TARGETS.has(target)) {
  throw new Error(`Unknown electron-builder target "${target}"; expected --linux or --win`);
}

const root = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
const electronVersion = root.devDependencies?.electron;
if (typeof electronVersion !== 'string') {
  throw new Error('package.json devDependencies.electron is required for packaging');
}

// Run the JS entry through node instead of the `.bin` shim: on Windows the
// shim is `electron-builder.cmd`, which CreateProcess cannot execute directly.
const builder = join(REPO_ROOT, 'node_modules', 'electron-builder', 'cli.js');
const result = spawnSync(
  process.execPath,
  [
    builder,
    target,
    '--config',
    join(APP_ROOT, 'electron-builder.yml'),
    `--config.electronVersion=${electronVersion}`,
    ...extra,
  ],
  { cwd: APP_ROOT, stdio: 'inherit' },
);

if (result.error !== undefined) {
  throw result.error;
}
process.exit(result.status ?? 1);
