import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Options `createServer` needs to run `siqraft mcp --live` from the package. */
export interface PackagedCli {
  /** `<resources>/bin/siqraft[.cmd]` — the wrapper that starts Electron as Node. */
  readonly cliMain: string;
  /** Launcher that runs the wrapper (P02, W02). */
  readonly nodeCommand: string;
  /** Arguments the launcher needs before the wrapper path, e.g. `/c` for `cmd.exe`. */
  readonly cliArgs: readonly string[];
}

/** Where to look for the OpenCode binary bundled by H01. */
export interface OpencodeBinaryLocation {
  /** Electron's `process.resourcesPath`; only used when `isPackaged`. */
  readonly resourcesPath: string;
  readonly platform: NodeJS.Platform;
  /** `process.arch`; the lock pins `x64` builds for Linux and Windows. */
  readonly arch: string;
  /** `app.isPackaged`. In a checkout the binary lives under `apps/desktop/build`. */
  readonly isPackaged: boolean;
  /** Repository app root in dev mode; defaults to the directory above `dist/`. */
  readonly appRoot?: string;
}

/**
 * Absolute path to the pinned OpenCode binary (H01).
 *
 * Packaged builds ship it as `extraResources` next to the app:
 * `<resources>/opencode/opencode[.exe]`. In a checkout, `scripts/fetch-opencode.mjs`
 * stages the same file in `apps/desktop/build/opencode/<platform>-<arch>/`, so
 * the server can spawn the pinned binary instead of whatever is on `PATH`.
 */
export function opencodeBinaryPath(location: OpencodeBinaryLocation): string {
  const binary = location.platform === 'win32' ? 'opencode.exe' : 'opencode';
  if (location.isPackaged) {
    return join(location.resourcesPath, 'opencode', binary);
  }
  const appRoot = location.appRoot ?? fileURLToPath(new URL('..', import.meta.url));
  return join(appRoot, 'build', 'opencode', `${location.platform}-${location.arch}`, binary);
}

/**
 * Where to look for the Linux window icon staged for `BrowserWindow({ icon })`.
 */
export interface WindowIconLocation {
  /** Electron's `process.resourcesPath`; only used when `isPackaged`. */
  readonly resourcesPath: string;
  /** `app.isPackaged`. In a checkout the icons live under `apps/desktop/build`. */
  readonly isPackaged: boolean;
  /** Repository app root in dev mode; defaults to the directory above `dist/`. */
  readonly appRoot?: string;
}

/**
 * X13: absolute path to the Linux window icon.
 *
 * Packaged builds ship it as `extraResources` (`<resources>/icon.png`) because
 * an AppImage without desktop integration and an X11 window get no icon from
 * the `.desktop` entry. In a checkout `npm run icons` renders the same PNG into
 * `apps/desktop/build/icons/`.
 *
 * 128 px is deliberate: in the Electron 45/X11 check Chromium published
 * `_NET_WM_ICON` for 128 px but silently dropped 256 and 512 px, while the
 * launcher still gets the larger hicolor PNGs from `build/icons`.
 */
export function windowIconPath(location: WindowIconLocation): string {
  if (location.isPackaged) {
    return join(location.resourcesPath, 'icon.png');
  }
  const appRoot = location.appRoot ?? fileURLToPath(new URL('..', import.meta.url));
  return join(appRoot, 'build', 'icons', '128x128.png');
}

/**
 * Launcher for the Windows `.cmd` shim: `ComSpec` names the command shell, so
 * the wrapper does not depend on `cmd.exe` being on `PATH`.
 */
function windowsCommandShell(env: NodeJS.ProcessEnv): string {
  const comSpec = env['ComSpec'];
  return comSpec === undefined || comSpec === '' ? 'cmd.exe' : comSpec;
}

/**
 * Returns the packaged CLI wrapper (P02, W02) or `undefined` when the platform
 * has no packaged wrapper yet, so the callers keep the in-repository defaults.
 *
 * `AgentManager` starts `siqraft mcp --live` as `<nodeCommand> <cliArgs…>
 * <cliMain> mcp --live …`. Linux ships a POSIX shell script, so the launcher is
 * `/bin/sh` and no prefix arguments are needed. Windows ships `siqraft.cmd`,
 * which the command shell (`ComSpec`, falling back to `cmd.exe`) runs only
 * after `/c`.
 *
 * macOS keeps the same POSIX wrapper at `<app>.app/Contents/Resources/bin/siqraft`
 * and runs it through `/bin/sh`; `process.resourcesPath` already points at
 * `<app>.app/Contents/Resources`, so the wrapper resolves its siblings
 * `app.asar/…` and `../MacOS/Siqraft` (the Electron binary) relative to itself.
 */
export function packagedCli(
  resourcesPath: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv = process.env,
): PackagedCli | undefined {
  if (platform === 'win32') {
    return {
      cliMain: join(resourcesPath, 'bin', 'siqraft.cmd'),
      nodeCommand: windowsCommandShell(env),
      cliArgs: ['/c'],
    };
  }
  if (platform === 'darwin') {
    return {
      cliMain: join(resourcesPath, 'bin', 'siqraft'),
      nodeCommand: '/bin/sh',
      cliArgs: [],
    };
  }
  return {
    cliMain: join(resourcesPath, 'bin', 'siqraft'),
    nodeCommand: '/bin/sh',
    cliArgs: [],
  };
}
