/**
 * Assembles `apps/desktop/build/app` — the directory electron-builder packs.
 *
 * electron-builder cannot follow the npm workspace symlinks (`node_modules/@siqraft/*`
 * point outside the app directory), and the built package output must keep its
 * monorepo-relative layout. The staging directory is a flat `node_modules` tree: every workspace package is copied to its package name and
 * every production dependency of the lockfile is copied next to it.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, '..');
const REPO_ROOT = resolve(APP_ROOT, '../..');
const STAGING = join(APP_ROOT, 'build/app');

/** Workspace packages that end up inside the asar. */
const WORKSPACES = [
  'apps/desktop',
  'apps/web',
  'packages/core',
  'packages/commands',
  'packages/protocol',
  'packages/server',
  'packages/mcp',
  'packages/cli',
];

/** Build outputs that must not be shipped. */
const SKIPPED = [/\.map$/, /\.d\.ts$/, /\.d\.ts\.map$/, /\.test\.[cm]?js$/, /\.test\.d\.ts$/];

const dest = (path) => join(REPO_ROOT, path);

function readJson(path) {
  return JSON.parse(readFileSync(dest(path), 'utf8'));
}

function copyWorkspace(directory) {
  const source = dest(directory);
  const manifest = readJson(`${directory}/package.json`);
  const output = join(STAGING, 'node_modules', ...manifest.name.split('/'));

  mkdirSync(output, { recursive: true });
  cpSync(join(source, 'package.json'), join(output, 'package.json'));

  const dist = join(source, 'dist');
  if (!existsSync(dist)) {
    throw new Error(`Missing build output ${relative(REPO_ROOT, dist)}; run the build first`);
  }
  cpSync(dist, join(output, 'dist'), {
    recursive: true,
    filter: (path) => !SKIPPED.some((pattern) => pattern.test(path)),
  });
  return { name: manifest.name, version: manifest.version };
}

// electron-builder's dependency walker starts from the app package.json, so the
// staging tree has to declare what it already contains.
function copyDependencyTree() {
  const lock = readJson('package-lock.json');
  const declared = new Map();
  const entries = Object.entries(lock.packages)
    .filter(
      ([path, meta]) => path.startsWith('node_modules/') && meta.dev !== true && meta.link !== true,
    )
    .sort(([left], [right]) => left.split('/').length - right.split('/').length);

  for (const [path, meta] of entries) {
    if (!existsSync(dest(path))) {
      continue;
    }
    cpSync(dest(path), join(STAGING, path), { recursive: true, dereference: true });
    if (meta.dev === false || meta.optional !== true) {
      const manifest = readJson(join(path, 'package.json'));
      declared.set(manifest.name, manifest.version);
    }
  }
  return declared;
}

rmSync(STAGING, { recursive: true, force: true });
mkdirSync(join(STAGING, 'node_modules'), { recursive: true });

const root = readJson('package.json');
const dependencies = {};

for (const workspace of WORKSPACES) {
  const manifest = copyWorkspace(workspace);
  dependencies[manifest.name] = manifest.version;
}
for (const [name, version] of copyDependencyTree()) {
  dependencies[name] ??= version;
}

const stagingManifest = {
  name: 'siqraft',
  productName: 'Siqraft',
  version: root.version,
  description: 'SIGame package editor with an AI agent chat',
  homepage: 'https://github.com/ahruslan17/siqraft',
  author: { name: 'Siqraft contributors' },
  license: 'MIT',
  private: true,
  type: 'module',
  main: 'node_modules/@siqraft/desktop/dist/main.js',
  dependencies: Object.fromEntries(
    Object.entries(dependencies).sort(([left], [right]) => left.localeCompare(right)),
  ),
};

writeFileSync(join(STAGING, 'package.json'), `${JSON.stringify(stagingManifest, null, 2)}\n`);

// Sanity checks: the packaged main process and CLI entry must exist.
for (const entry of [
  'node_modules/@siqraft/desktop/dist/main.js',
  'node_modules/@siqraft/cli/dist/main.js',
  'node_modules/@siqraft/web/dist/index.html',
]) {
  if (!existsSync(join(STAGING, entry))) {
    throw new Error(`Staging is incomplete: ${entry} is missing`);
  }
}

const size = directorySize(STAGING);
process.stdout.write(
  `pack: ${relative(REPO_ROOT, STAGING)} (${(size / 1024 / 1024).toFixed(1)} MiB)\n`,
);
process.stdout.write(
  `pack: ${readdirSync(join(STAGING, 'node_modules')).length} node_modules entries\n`,
);

function directorySize(directory) {
  let total = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    total += entry.isDirectory() ? directorySize(path) : statSync(path).size;
  }
  return total;
}
