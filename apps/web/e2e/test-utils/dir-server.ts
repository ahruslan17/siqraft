import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Helper for screenshot specs that need a crash/restart recovery journal.
 * Lives in `test-utils/` because dependency-cruiser forbids `node:*` imports
 * in `apps/web` specs (INV-M6).
 */
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const CLI = fileURLToPath(new URL('../../../../packages/cli/dist/main.js', import.meta.url));

export interface DirServer {
  readonly url: string;
  kill(): Promise<void>;
  stop(): Promise<void>;
}

export async function createTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'siqraft-rd12c-'));
}

export async function removeTempDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}

/** Starts `siqraft serve` with no package on the given profile directory. */
export async function startDirServer(dir: string): Promise<DirServer> {
  const child: ChildProcess = spawn(process.execPath, [CLI, 'serve', '--no-open'], {
    cwd: ROOT,
    env: {
      ...process.env,
      XDG_DATA_HOME: dir,
      XDG_CONFIG_HOME: join(dir, 'config'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });

  const url = await new Promise<string>((resolve, reject) => {
    let stdout = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      const match = /Siqraft is running at (\S+)/.exec(stdout);
      if (match?.[1] !== undefined) {
        resolve(match[1]);
      }
    });
    child.once('exit', (code) => {
      reject(new Error(`siqraft serve exited with ${String(code)}: ${stderr}`));
    });
  });

  const waitExit = (): Promise<void> =>
    new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve();
        return;
      }
      child.once('exit', () => resolve());
    });

  return {
    url,
    kill: () => {
      child.kill('SIGKILL');
      return waitExit();
    },
    stop: async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        await waitExit();
      }
    },
  };
}
