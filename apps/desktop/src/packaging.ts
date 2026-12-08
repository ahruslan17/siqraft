import { join } from 'node:path';

/** Options `createServer` needs to run `siqraft mcp --live` from the package. */
export interface PackagedCli {
  /** `<resources>/bin/siqraft` — the wrapper that starts Electron as Node. */
  readonly cliMain: string;
  /** Shell used to run the wrapper; the wrapper itself is a POSIX script. */
  readonly nodeCommand: string;
}

/**
 * Returns the packaged CLI wrapper (P02) or `undefined` when the platform has no
 * packaged wrapper yet, so the callers keep the in-repository defaults.
 *
 * `AgentManager` starts `siqraft mcp --live` as `<nodeCommand> <cliMain> mcp
 * --live …`, so a shell script needs a shell: electron-builder ships the wrapper
 * with `extraResources` and a `.deb`/AppImage has `/bin/sh` (POSIX-only for now;
 * the Windows package is P07).
 */
export function packagedCli(
  resourcesPath: string,
  platform: NodeJS.Platform,
): PackagedCli | undefined {
  if (platform === 'win32') {
    return undefined;
  }
  return {
    cliMain: join(resourcesPath, 'bin', 'siqraft'),
    nodeCommand: '/bin/sh',
  };
}
