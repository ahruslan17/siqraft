import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveOpencodeBinary } from './binary.js';
import { buildOpencodeConfig, writeOpencodeConfig } from './config.js';
import { buildAgentEnvironment } from './environment.js';

const FAKE_OPENCODE_KEY = 'oc_sk_contract_should_never_be_written';
const FAKE_PROVIDER_KEY = 'sk-contract-should-never-be-written';

interface RunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function run(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  cwd: string,
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, [...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.on('error', () => resolve({ code: null, stdout, stderr }));
  });
}

async function binaryOrUndefined(): Promise<string | undefined> {
  try {
    return (await resolveOpencodeBinary()).path;
  } catch {
    return undefined;
  }
}

const binary = await binaryOrUndefined();
if (binary === undefined) {
  console.warn(
    'OpenCode contract tests skipped: the pinned binary is not fetched ' +
      '(run `node apps/desktop/scripts/fetch-opencode.mjs` or set SIQRAFT_OPENCODE_BIN).',
  );
}
const contract = binary === undefined ? describe.skip : describe;

const directories: string[] = [];

afterAll(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

contract('built-in OpenCode contract (H03)', () => {
  let dataDir = '';
  let env: NodeJS.ProcessEnv = {};

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'siqraft-opencode-contract-'));
    directories.push(dataDir);
    await writeOpencodeConfig(dataDir, {
      custom: { baseURL: 'http://127.0.0.1:1/v1', models: ['fake-model'] },
      websearch: { enabled: true },
    });
    env = buildAgentEnvironment({
      dataDir,
      keys: { opencodeApiKey: FAKE_OPENCODE_KEY, providerApiKey: FAKE_PROVIDER_KEY },
    });
  });

  it('INV-H2: debug paths and config stay under <dataDir>/agent', async () => {
    const paths = await run(binary ?? '', ['debug', 'paths'], env, join(dataDir, 'agent', 'home'));
    expect(paths.code, paths.stderr).toBe(0);
    expect(paths.stdout).toContain(join(dataDir, 'agent'));
    if (!homedir().startsWith(dataDir)) {
      expect(paths.stdout).not.toContain(homedir());
    }

    const config = await run(
      binary ?? '',
      ['debug', 'config', '--standalone'],
      env,
      join(dataDir, 'agent', 'home'),
    );
    expect(config.code, config.stderr).toBe(0);
    expect(config.stdout).toContain('opencode.jsonc');
    expect(config.stdout).not.toContain(homedir());
  }, 60_000);

  it('INV-A1: neither fake key appears in any file under <dataDir>/agent', async () => {
    const files = await readdir(join(dataDir, 'agent'), { recursive: true });
    for (const file of files) {
      const text = await readFile(join(dataDir, 'agent', file), 'utf8').catch(() => '');
      expect(text, file).not.toContain(FAKE_OPENCODE_KEY);
      expect(text, file).not.toContain(FAKE_PROVIDER_KEY);
    }
  });

  it('generated config has no keys but names the provider env variable', () => {
    const config = buildOpencodeConfig({
      custom: { baseURL: 'http://127.0.0.1:1/v1', models: ['fake-model'] },
      websearch: { enabled: true },
      opencodeApiKey: FAKE_OPENCODE_KEY,
      providerApiKey: FAKE_PROVIDER_KEY,
    });
    const text = JSON.stringify(config);
    expect(text).not.toContain(FAKE_OPENCODE_KEY);
    expect(text).not.toContain(FAKE_PROVIDER_KEY);
    expect(text).toContain('SIQRAFT_PROVIDER_KEY');
  });
});
