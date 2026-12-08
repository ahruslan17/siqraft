import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

/** Local IPC endpoint for the live MCP bridge. */
export interface BridgeEndpoint {
  /** Unix socket path or Windows named pipe. */
  readonly path: string;
  /**
   * Named pipes need neither a parent directory nor `chmod`/unlink cleanup;
   * only the Windows branch produces them.
   */
  readonly namedPipe: boolean;
}

/**
 * Per-process bridge endpoint: a random Unix socket in `<dataDir>/run` on
 * POSIX systems and a random named pipe (`\\.\pipe\siqraft-<rand>`) on Windows.
 */
export function bridgeEndpoint(
  dataDir: string,
  platform: NodeJS.Platform = process.platform,
): BridgeEndpoint {
  const suffix = randomBytes(8).toString('hex');
  if (platform === 'win32') {
    return { path: `\\\\.\\pipe\\siqraft-${suffix}`, namedPipe: true };
  }
  return { path: join(dataDir, 'run', `mcp-${suffix}.sock`), namedPipe: false };
}
