/**
 * Runs electron-builder for the desktop application (P02, W02, MAC02).
 *
 * Usage: `node scripts/dist.mjs [--linux|--win|--mac] [electron-builder flags...]`.
 * The target defaults to `--linux`; extra flags are forwarded, so `--win --dir`
 * produces the unpacked app for a smoke run without an installer.
 *
 * MAC02: for `--mac` the pinned OpenCode binary is staged for every requested
 * architecture first (`--arm64`, `--x64`; the host architecture when neither is
 * given). electron-builder expands `build/opencode/darwin-${arch}/opencode`
 * from `electron-builder.yml`, and a cross-arch build on one runner needs both
 * architectures staged before it starts.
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

const TARGETS = new Set(['--linux', '--win', '--mac']);
const ARCH_FLAGS = new Map([
  ['--arm64', 'arm64'],
  ['--x64', 'x64'],
]);
const [target = '--linux', ...extra] = process.argv.slice(2);
if (!TARGETS.has(target)) {
  throw new Error(`Unknown electron-builder target "${target}"; expected --linux, --win or --mac`);
}

const root = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
const electronVersion = root.devDependencies?.electron;
if (typeof electronVersion !== 'string') {
  throw new Error('package.json devDependencies.electron is required for packaging');
}

/**
 * MAC02: `electron-builder --mac` defaults to the host architecture, so the
 * same default applies to the OpenCode staging step. Explicit `--arm64`/`--x64`
 * flags are passed through to electron-builder unchanged.
 */
function stageOpencode() {
  if (target !== '--mac') {
    return;
  }
  const requested = extra.map((flag) => ARCH_FLAGS.get(flag)).filter((arch) => arch !== undefined);
  for (const arch of requested.length > 0 ? requested : [process.arch]) {
    if (arch !== 'x64' && arch !== 'arm64') {
      throw new Error(`Unsupported macOS architecture "${arch}"; expected x64 or arm64`);
    }
    const result = spawnSync(
      process.execPath,
      [join(HERE, 'fetch-opencode.mjs'), '--platform', 'darwin', '--arch', arch],
      { cwd: APP_ROOT, stdio: 'inherit' },
    );
    if (result.error !== undefined) {
      throw result.error;
    }
    if (result.status !== 0) {
      process.exit(result.status ?? 1);
    }
  }
}

stageOpencode();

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
