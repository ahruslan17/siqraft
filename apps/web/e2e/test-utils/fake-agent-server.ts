import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { demoPackageBytes } from '../demo-package.js';
import { prepareFakeOpencode } from './opencode-agent.js';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const CLI = fileURLToPath(new URL('../../../../packages/cli/dist/main.js', import.meta.url));
const FAKE_AGENT = fileURLToPath(
  new URL('../../../../packages/server/test-agent/fake-acp-agent.ts', import.meta.url),
);

export interface FakeAgentServer {
  readonly baseUrl: string;
  stop(): Promise<void>;
}

/** Starts `siqraft serve` with the fake ACP agent and one scripted turn. */
export async function startFakeAgentServer(
  scenario: readonly string[],
  name = 'fake-agent',
): Promise<FakeAgentServer> {
  const dataDir = await mkdtemp(join(tmpdir(), `siqraft-${name}-`));
  const packageFile = join(dataDir, 'prague.siq');
  await writeFile(packageFile, demoPackageBytes());
  const scenarioFile = join(dataDir, 'scenario.json');
  await writeFile(scenarioFile, `${JSON.stringify(scenario, null, 2)}\n`, 'utf8');
  const agentsDir = join(dataDir, 'siqraft');
  await mkdir(agentsDir, { recursive: true });
  await mkdir(join(agentsDir, 'agent'), { recursive: true });
  await writeFile(
    join(agentsDir, 'agent', 'settings.json'),
    `${JSON.stringify(
      {
        custom: {
          baseURL: 'http://127.0.0.1:9/v1',
          models: ['fake-model'],
          selectedModel: 'fake-model',
        },
        websearch: { enabled: true },
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  await writeFile(
    join(agentsDir, 'agents.json'),
    `${JSON.stringify(
      [
        {
          name: 'Fake ACP',
          command: process.execPath,
          args: ['--experimental-strip-types', FAKE_AGENT],
        },
      ],
      null,
      2,
    )}\n`,
    'utf8',
  );

  const fakeOpencode = await prepareFakeOpencode(dataDir, FAKE_AGENT, scenarioFile);
  const child: ChildProcess = spawn(process.execPath, [CLI, 'serve', packageFile, '--no-open'], {
    cwd: ROOT,
    env: {
      ...process.env,
      XDG_DATA_HOME: dataDir,
      SIQRAFT_OPENCODE_BIN: fakeOpencode.bin,
      SIQRAFT_OPENCODE_LOCK: fakeOpencode.lock,
      FAKE_AGENT_SCRIPT: scenarioFile,
      SIQRAFT_PROVIDER_KEY: 'test-provider-key',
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
