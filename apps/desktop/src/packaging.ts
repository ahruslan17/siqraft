import { join } from 'node:path';

/** Options `createServer` needs to run `siqraft mcp --live` from the package. */
export interface PackagedCli {
  /** `<resources>/bin/siqraft[.cmd]` — the wrapper that starts Electron as Node. */
  readonly cliMain: string;
  /** Launcher that runs the wrapper (P02, W02). */
  readonly nodeCommand: string;
  /** Arguments the launcher needs before the wrapper path, e.g. `/c` for `cmd.exe`. */
  readonly cliArgs: readonly string[];
}

/**
 * Returns the packaged CLI wrapper (P02, W02) or `undefined` when the platform
 * has no packaged wrapper yet, so the callers keep the in-repository defaults.
 *
 * `AgentManager` starts `siqraft mcp --live` as `<nodeCommand> <cliArgs…>
 * <cliMain> mcp --live …`. Linux ships a POSIX shell script, so the launcher is
 * `/bin/sh` and no prefix arguments are needed. Windows ships `siqraft.cmd`,
 * which `cmd.exe` runs only after `/c`.
 */
export function packagedCli(
  resourcesPath: string,
  platform: NodeJS.Platform,
): PackagedCli | undefined {
  if (platform === 'win32') {
    return {
      cliMain: join(resourcesPath, 'bin', 'siqraft.cmd'),
      nodeCommand: 'cmd.exe',
      cliArgs: ['/c'],
    };
  }
  return {
    cliMain: join(resourcesPath, 'bin', 'siqraft'),
    nodeCommand: '/bin/sh',
    cliArgs: [],
  };
}
