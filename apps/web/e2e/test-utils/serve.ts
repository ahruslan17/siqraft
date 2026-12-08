import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { demoPackageBytes } from '../demo-package.js';

/**
 * Starts the real `siqraft serve` with a temporary profile that launches the
 * scriptable fake ACP agent (A01). P07 needs one screenshot with a real agent
 * turn, and the in-process Web backend has no chat, so the shot has to run
 * against the server.
 *
 * Lives in `test-utils/` on purpose: dependency-cruiser forbids `node:*`
 * imports in `apps/web` except tests and `/test-utils` (INV-M6).
 */
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const CLI = fileURLToPath(new URL('../../../../packages/cli/dist/main.js', import.meta.url));
const FAKE_AGENT = fileURLToPath(
  new URL('../../../../packages/server/test-agent/fake-acp-agent.ts', import.meta.url),
);

export interface DemoServer {
  readonly baseUrl: string;
  stop(): Promise<void>;
}

/**
 * Starts the demo server with a fake ACP profile. `agentName` is the profile
 * title shown in the UI and the ACP display name reported by the fake agent;
 * screenshot runs pass a neutral demo name instead of the internal one.
 */
export async function startDemoServer(
  scenario: readonly string[],
  agentName = 'Fake ACP',
): Promise<DemoServer> {
  const dataDir = await mkdtemp(join(tmpdir(), 'siqraft-itch-'));
  const packageFile = join(dataDir, 'prague.siq');
  await writeFile(packageFile, demoPackageBytes());

  const scenarioFile = join(dataDir, 'scenario.json');
  await writeFile(scenarioFile, `${JSON.stringify(scenario, null, 2)}\n`, 'utf8');

  const agentsDir = join(dataDir, 'siqraft');
  await mkdir(agentsDir, { recursive: true });
  await writeFile(
    join(agentsDir, 'agents.json'),
    `${JSON.stringify(
      [
        {
          name: agentName,
          command: process.execPath,
          args: ['--experimental-strip-types', FAKE_AGENT],
        },
      ],
      null,
      2,
    )}\n`,
    'utf8',
  );

  const child: ChildProcess = spawn(process.execPath, [CLI, 'serve', packageFile, '--no-open'], {
    cwd: ROOT,
    env: {
      ...process.env,
      // `siqraft serve` reads custom profiles from `<XDG_DATA_HOME>/siqraft`.
      XDG_DATA_HOME: dataDir,
      FAKE_AGENT_SCRIPT: scenarioFile,
      FAKE_AGENT_NAME: agentName,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });

  let stopped = false;
  const stop = async (): Promise<void> => {
    if (stopped) {
      return;
    }
    stopped = true;
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
      });
    }
    await rm(dataDir, { recursive: true, force: true });
  };

  const baseUrl = await new Promise<string>((resolve, reject) => {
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

  return { baseUrl, stop };
}
