import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AgentError } from './errors.js';
import { OPENCODE_BINARY_SHA256, OPENCODE_VERSION } from './opencode-lock.js';

/** Absolute binary plus the digest it must match (H03, INV-H3). */
export interface OpencodeBinary {
  readonly path: string;
  readonly sha256: string;
}

export interface ResolveOpencodeBinaryOptions {
  /** Explicit path from the host (`opencodeBinaryPath()` in Desktop). */
  readonly binaryPath?: string;
  /** Explicit digest; defaults to `opencode.lock.json` or the pinned table. */
  readonly binarySha256?: string;
  /** Lock file to read; defaults to the repository copy. */
  readonly lockPath?: string;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Test seam: skip the digest comparison (never used in production). */
  readonly verify?: boolean;
}

interface LockFile {
  readonly version?: string;
  readonly platforms?: Record<string, { readonly binarySha256?: string }>;
}

interface CacheEntry {
  readonly mtimeMs: number;
  readonly size: number;
  readonly sha256: string;
}

const hashCache = new Map<string, CacheEntry>();

function devRoot(): string {
  return fileURLToPath(new URL('../../../../', import.meta.url));
}

function binaryName(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'opencode.exe' : 'opencode';
}

function platformKey(platform: NodeJS.Platform, arch: string): string {
  return `${platform}-${arch}`;
}

/** Path used in a checkout when neither the host nor the environment names one. */
export function defaultOpencodeBinaryPath(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string {
  return join(
    devRoot(),
    'apps',
    'desktop',
    'build',
    'opencode',
    platformKey(platform, arch),
    binaryName(platform),
  );
}

export function defaultOpencodeLockPath(): string {
  return join(devRoot(), 'apps', 'desktop', 'opencode.lock.json');
}

async function readLockDigest(
  options: ResolveOpencodeBinaryOptions,
  key: string,
): Promise<string | undefined> {
  const lockPath =
    options.lockPath ?? options.env?.['SIQRAFT_OPENCODE_LOCK'] ?? defaultOpencodeLockPath();
  try {
    const lock = JSON.parse(await readFile(lockPath, 'utf8')) as LockFile;
    return lock.platforms?.[key]?.binarySha256;
  } catch {
    // A packaged build does not ship the repository lock; the pinned table below
    // is the same data and is checked against the lock by a unit test.
    return undefined;
  }
}

export async function sha256File(path: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolveHash(hash.digest('hex')));
  });
}

/** Digest cached by mtime and size so every session does not rehash 260 MB. */
export async function sha256FileCached(path: string): Promise<string> {
  const info = await stat(path);
  const cached = hashCache.get(path);
  if (cached !== undefined && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
    return cached.sha256;
  }
  const digest = await sha256File(path);
  hashCache.set(path, { mtimeMs: info.mtimeMs, size: info.size, sha256: digest });
  return digest;
}

/** Test seam: forget cached digests (tampering tests rewrite files in place). */
export function clearOpencodeHashCache(): void {
  hashCache.clear();
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the pinned binary and its expected digest. A missing binary is
 * `agent.binaryMissing` with an install hint; a digest mismatch is
 * `agent.binaryTampered` (INV-H3) and the agent must not start.
 */
export async function resolveOpencodeBinary(
  options: ResolveOpencodeBinaryOptions = {},
): Promise<OpencodeBinary> {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const env = options.env ?? process.env;
  const key = platformKey(platform, arch);
  const binaryPath =
    options.binaryPath ??
    (env['SIQRAFT_OPENCODE_BIN'] !== undefined && env['SIQRAFT_OPENCODE_BIN'] !== ''
      ? env['SIQRAFT_OPENCODE_BIN']
      : defaultOpencodeBinaryPath(platform, arch));

  if (!(await exists(binaryPath))) {
    throw new AgentError(
      'agent.binaryMissing',
      `OpenCode ${OPENCODE_VERSION} is not installed at ${binaryPath}. ` +
        'Install the application package or set SIQRAFT_OPENCODE_BIN.',
    );
  }

  const expected =
    options.binarySha256 ?? (await readLockDigest(options, key)) ?? OPENCODE_BINARY_SHA256[key];
  if (options.verify === false) {
    return { path: binaryPath, sha256: expected ?? '' };
  }
  if (expected === undefined) {
    throw new AgentError(
      'agent.binaryMissing',
      `No pinned OpenCode digest for ${key}; expected ${OPENCODE_VERSION}.`,
    );
  }

  const actual = await sha256FileCached(binaryPath);
  if (actual !== expected) {
    throw new AgentError(
      'agent.binaryTampered',
      `OpenCode binary ${binaryPath} does not match the pinned sha256.`,
    );
  }
  return { path: binaryPath, sha256: expected };
}
