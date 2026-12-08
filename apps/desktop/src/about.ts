import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { defaultDataDir } from '@siqraft/server';
import { app, shell } from 'electron';

/** Data shown by the About dialog in the renderer. */
export interface DesktopAboutInfo {
  readonly version: string;
  readonly commit: string;
  readonly dataDir: string;
  readonly logsDir: string;
  readonly sessionsDir: string;
}

/**
 * Paths and build identifiers for the About dialog (P05). The server creates
 * its state under `defaultDataDir()`, so the dialog must show the same root.
 */
export function aboutInfo(): DesktopAboutInfo {
  const dataDir = defaultDataDir();
  const sessionsDir = join(dataDir, 'sessions');
  return {
    version: app.getVersion(),
    commit: process.env['SIQRAFT_COMMIT'] ?? 'dev',
    dataDir,
    // Agent logs live next to each session working folder as `agent.log`.
    logsDir: sessionsDir,
    sessionsDir,
  };
}

/** Opens the per-user data directory, creating it on first use. */
export async function openDataDir(): Promise<void> {
  const { dataDir } = aboutInfo();
  await mkdir(dataDir, { recursive: true });
  await openPath(dataDir);
}

async function openPath(target: string): Promise<void> {
  const result = await shell.openPath(target);
  if (result !== '') {
    throw new Error(result);
  }
}
