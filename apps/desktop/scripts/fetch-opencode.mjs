#!/usr/bin/env node
/**
 * H01: downloads the pinned OpenCode binary and stages it for packaging.
 *
 * `opencode.lock.json` pins one release asset per platform with the sha256 of
 * both the archive and the binary inside it. The archive is kept in
 * `$SIQRAFT_OPENCODE_CACHE` (default `~/.cache/siqraft/opencode`) under the
 * pinned version, so a second run on the same machine works offline. The binary
 * is unpacked to `apps/desktop/build/opencode/<platform>-<arch>/`, which is
 * what `electron-builder.yml` copies into `resources/opencode/`.
 *
 * Both digests are checked on every run: a tampered or stale cache entry fails
 * the build instead of silently shipping a different binary. The vendor file is
 * copied byte for byte, so the Windows Authenticode signature stays valid.
 *
 * `--arch <x64|arm64>` (default: `process.arch`) selects the pinned
 * architecture, and `--platform <darwin|linux|win32>` (default:
 * `process.platform`) selects the OS. The macOS packages strip the
 * architecture from the release asset name (`opencode-darwin-<arch>.zip`), and
 * MAC02 stages the other architecture when a runner builds both bundles.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, '..');
const LOCK_FILE = join(APP_ROOT, 'opencode.lock.json');
const DEFAULT_CACHE_ROOT = join(homedir(), '.cache', 'siqraft', 'opencode');
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const ARCHES = new Set(['x64', 'arm64']);
const PLATFORMS = new Set(['darwin', 'linux', 'win32']);

/**
 * `--arch <x64|arm64>` or `--arch=<x64|arm64>`; defaults to the host
 * architecture. Only the pinned architectures are accepted, so a typo fails
 * loudly instead of looking for a lock entry that will never exist.
 */
function parseArch(argv) {
  let arch = process.arch;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--arch') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new Error('--arch requires a value (x64 or arm64)');
      }
      arch = value;
      index += 1;
    } else if (argument.startsWith('--arch=')) {
      arch = argument.slice('--arch='.length);
    }
  }
  if (!ARCHES.has(arch)) {
    throw new Error(`unsupported --arch "${arch}"; expected x64 or arm64`);
  }
  return arch;
}

/**
 * `--platform <darwin|linux|win32>` or `--platform=<…>`; defaults to the host
 * platform. `scripts/dist.mjs --mac` passes `darwin` explicitly, which also
 * lets a Linux checkout validate the macOS staging layout.
 */
function parsePlatform(argv) {
  let platform = process.platform;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--platform') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new Error('--platform requires a value (darwin, linux or win32)');
      }
      platform = value;
      index += 1;
    } else if (argument.startsWith('--platform=')) {
      platform = argument.slice('--platform='.length);
    }
  }
  if (!PLATFORMS.has(platform)) {
    throw new Error(`unsupported --platform "${platform}"; expected darwin, linux or win32`);
  }
  return platform;
}

function sha256(path) {
  return new Promise((resolveHash, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolveHash(hash.digest('hex')));
  });
}

async function verify(path, expected, kind) {
  const actual = await sha256(path);
  if (actual !== expected) {
    throw new Error(
      `${kind} sha256 mismatch for ${path}\n  expected ${expected}\n  actual   ${actual}\n` +
        'Delete the file/cache entry and run the fetch again.',
    );
  }
}

async function download(url, destination) {
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok || response.body === null) {
    throw new Error(`cannot download ${url}: HTTP ${response.status}`);
  }
  process.stdout.write(`fetch-opencode: downloading ${url}\n`);
  await pipeline(response.body, createWriteStream(destination));
}

function extractTarGz(archive, destination) {
  const result = spawnSync('tar', ['-xzf', archive, '-C', destination], { stdio: 'inherit' });
  if (result.error !== undefined) {
    throw new Error(`cannot run tar: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`tar exited with ${result.status} for ${archive}`);
  }
}

function extractZip(archive, destination) {
  if (process.platform === 'win32') {
    // Windows ships bsdtar (`System32\tar.exe`), and it reads zip archives.
    // `Expand-Archive` is unusable here: on the GitHub runner the PowerShell 7
    // module fails with "Cannot find an overload for ExtractToDirectory".
    const tar = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe');
    const result = spawnSync(tar, ['-xf', archive, '-C', destination], { stdio: 'inherit' });
    if (result.error !== undefined) {
      throw new Error(`cannot run tar: ${result.error.message}`);
    }
    if (result.status !== 0) {
      throw new Error(`tar exited with ${result.status} for ${archive}`);
    }
    return;
  }
  const result = spawnSync('unzip', ['-o', '-q', archive, '-d', destination], { stdio: 'inherit' });
  if (result.error !== undefined) {
    throw new Error(`cannot run unzip: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`unzip exited with ${result.status} for ${archive}`);
  }
}

function extract(archive, destination) {
  if (archive.endsWith('.tar.gz')) {
    extractTarGz(archive, destination);
    return;
  }
  if (archive.endsWith('.zip')) {
    extractZip(archive, destination);
    return;
  }
  throw new Error(`unsupported archive format: ${archive}`);
}

async function main() {
  const lock = JSON.parse(readFileSync(LOCK_FILE, 'utf8'));
  const platformKey = `${parsePlatform(process.argv.slice(2))}-${parseArch(process.argv.slice(2))}`;
  const entry = lock.platforms?.[platformKey];
  if (entry === undefined) {
    throw new Error(
      `no pinned OpenCode build for ${platformKey}; ` +
        `opencode.lock.json has ${Object.keys(lock.platforms ?? {}).join(', ')}`,
    );
  }

  const outputDirectory = join(APP_ROOT, 'build', 'opencode', platformKey);
  const outputPath = join(outputDirectory, entry.binary);
  if (existsSync(outputPath) && (await sha256(outputPath)) === entry.binarySha256) {
    process.stdout.write(`fetch-opencode: ${outputPath} already matches ${lock.version}\n`);
    return;
  }

  const cacheRoot = process.env.SIQRAFT_OPENCODE_CACHE ?? DEFAULT_CACHE_ROOT;
  const cacheDirectory = join(cacheRoot, lock.version);
  const archivePath = join(cacheDirectory, basename(new URL(entry.url).pathname));
  mkdirSync(cacheDirectory, { recursive: true });

  if (existsSync(archivePath)) {
    await verify(archivePath, entry.archiveSha256, 'cached archive');
    process.stdout.write(`fetch-opencode: using cached ${archivePath}\n`);
  } else {
    const partialPath = `${archivePath}.partial`;
    await download(entry.url, partialPath);
    const actual = await sha256(partialPath);
    if (actual !== entry.archiveSha256) {
      rmSync(partialPath, { force: true });
      throw new Error(
        `downloaded archive sha256 mismatch for ${entry.url}\n` +
          `  expected ${entry.archiveSha256}\n  actual   ${actual}`,
      );
    }
    renameSync(partialPath, archivePath);
  }

  const extractDirectory = mkdtempSync(join(cacheDirectory, 'extract-'));
  try {
    extract(archivePath, extractDirectory);
    const extractedPath = join(extractDirectory, entry.binary);
    if (!existsSync(extractedPath)) {
      throw new Error(`${entry.binary} is missing from ${archivePath}`);
    }
    await verify(extractedPath, entry.binarySha256, 'extracted binary');

    mkdirSync(outputDirectory, { recursive: true });
    const stagedPath = `${outputPath}.partial`;
    copyFileSync(extractedPath, stagedPath);
    if (process.platform !== 'win32') {
      chmodSync(stagedPath, 0o755);
    }
    renameSync(stagedPath, outputPath);
  } finally {
    rmSync(extractDirectory, { recursive: true, force: true });
  }

  const size = statSync(outputPath).size;
  process.stdout.write(
    `fetch-opencode: ${lock.version} ${platformKey} -> ${outputPath} ` +
      `(${(size / 1024 / 1024).toFixed(1)} MiB)\n`,
  );
}

try {
  await main();
} catch (error) {
  process.stderr.write(
    `fetch-opencode: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
}
