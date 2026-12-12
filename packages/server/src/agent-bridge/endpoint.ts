import { randomBytes } from 'node:crypto';
import type { Stats } from 'node:fs';
import { lstat, mkdir } from 'node:fs/promises';
import { tmpdir as osTmpdir } from 'node:os';
import { posix } from 'node:path';

/** Local IPC endpoint for the live MCP bridge. */
export interface BridgeEndpoint {
  /** Unix socket path or Windows named pipe. */
  readonly path: string;
  /**
   * Named pipes need neither a parent directory nor `chmod`/unlink cleanup;
   * only the Windows branch produces them.
   */
  readonly namedPipe: boolean;
  /**
   * Parent directory that has to exist before `listen()`; named pipes have
   * none. It is the real directory of `path`, not necessarily `<dataDir>/run`.
   */
  readonly dir?: string;
  /**
   * The directory lives in the shared system temp directory, so it needs the
   * symlink, ownership and permission checks that a private data directory
   * does not.
   */
  readonly sharedDir?: boolean;
}

/** Test seams for the platform-dependent socket rules. */
export interface BridgeEndpointOptions {
  readonly platform?: NodeJS.Platform;
  /** `sun_path` limit without the terminating NUL; defaults per platform. */
  readonly limit?: number;
  /** `os.tmpdir()` replacement for tests. */
  readonly tmpdir?: string;
  /** Current uid replacement for tests. */
  readonly uid?: number;
}

/** Test seams for creating the endpoint directory. */
export interface EndpointDirectoryOptions {
  readonly uid?: number;
}

/** Prefix of the short fallback directories in the system temp directory. */
const FALLBACK_PREFIX = 'siqraft-';

/**
 * `sun_path` holds 104 bytes on macOS and 108 on Linux, including the NUL
 * terminator. Everything else is treated like macOS.
 */
function socketPathLimit(platform: NodeJS.Platform): number {
  switch (platform) {
    case 'linux':
      return 107;
    case 'darwin':
      return 103;
    default:
      return 103;
  }
}

function fits(path: string, limit: number): boolean {
  return Buffer.byteLength(path) <= limit;
}

function currentUid(): number | undefined {
  return process.getuid?.();
}

/**
 * Per-process bridge endpoint: a random Unix socket in `<dataDir>/run` on
 * POSIX systems and a random named pipe (`\\.\pipe\siqraft-<rand>`) on Windows.
 *
 * A Unix socket path that does not fit into `sun_path` moves to
 * `<tmpdir>/siqraft-<uid>` and then to `/tmp/siqraft-<uid>`; the caller creates
 * and validates that directory through `prepareEndpointDirectory`. If even
 * `/tmp` does not fit, the call fails instead of binding a broken socket.
 */
export function bridgeEndpoint(
  dataDir: string,
  options: BridgeEndpointOptions = {},
): BridgeEndpoint {
  const platform = options.platform ?? process.platform;
  const suffix = randomBytes(8).toString('hex');
  if (platform === 'win32') {
    return { path: `\\\\.\\pipe\\siqraft-${suffix}`, namedPipe: true };
  }

  const name = `mcp-${suffix}.sock`;
  const limit = options.limit ?? socketPathLimit(platform);
  // Unix sockets only exist on POSIX, so these paths must not pick up the
  // host separator when the Unix branch is exercised on Windows.
  const runDir = posix.join(dataDir, 'run');
  const primary = posix.join(runDir, name);
  if (fits(primary, limit)) {
    return { path: primary, namedPipe: false, dir: runDir };
  }

  const uid = options.uid ?? currentUid();
  if (uid === undefined) {
    throw new Error(
      `Cannot determine the current user id for the Unix socket at ${primary}; ` +
        'set TMPDIR to a shorter path',
    );
  }
  const tempDir = options.tmpdir ?? osTmpdir();
  const candidates = [
    posix.join(tempDir, `${FALLBACK_PREFIX}${uid}`),
    posix.join('/tmp', `${FALLBACK_PREFIX}${uid}`),
  ];

  let tooLong = '';
  for (const dir of candidates) {
    const path = posix.join(dir, name);
    if (fits(path, limit)) {
      return { path, namedPipe: false, dir, sharedDir: true };
    }
    tooLong = path;
  }

  throw new Error(
    `The bridge Unix socket path is too long for ${platform}: ${tooLong} is ` +
      `${Buffer.byteLength(tooLong)} bytes, above the ${limit}-byte sun_path limit`,
  );
}

/**
 * Creates the endpoint's parent directory. The shared temp fallback must be
 * private to the current user, otherwise another account could bind or
 * replace the socket.
 */
export async function prepareEndpointDirectory(
  endpoint: BridgeEndpoint,
  options: EndpointDirectoryOptions = {},
): Promise<void> {
  const dir = endpoint.dir;
  if (endpoint.namedPipe || dir === undefined) {
    return;
  }
  if (endpoint.sharedDir !== true) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    return;
  }

  const uid = options.uid ?? currentUid();
  if (uid === undefined) {
    throw new Error(`Cannot determine the current user id for the socket directory ${dir}`);
  }
  await ensureSharedDirectory(dir, uid);
}

async function ensureSharedDirectory(dir: string, uid: number): Promise<void> {
  const existing = await lstatOrUndefined(dir);
  if (existing === undefined) {
    try {
      await mkdir(dir, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
    }
    assertSharedDirectory(dir, await lstat(dir), uid);
    return;
  }
  assertSharedDirectory(dir, existing, uid);
}

function assertSharedDirectory(dir: string, stats: Stats, uid: number): void {
  if (stats.isSymbolicLink()) {
    throw new Error(`Refusing to use the shared socket directory ${dir}: it is a symbolic link`);
  }
  if (!stats.isDirectory()) {
    throw new Error(`Refusing to use the shared socket directory ${dir}: it is not a directory`);
  }
  if (stats.uid !== uid) {
    throw new Error(
      `Refusing to use the shared socket directory ${dir}: it belongs to uid ` +
        `${stats.uid}, not the current user (uid ${uid})`,
    );
  }
  if ((stats.mode & 0o077) !== 0) {
    throw new Error(
      `Refusing to use the shared socket directory ${dir}: its permissions ` +
        `${formatMode(stats.mode)} allow other users`,
    );
  }
}

async function lstatOrUndefined(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

function formatMode(mode: number): string {
  return (mode & 0o777).toString(8).padStart(3, '0');
}
