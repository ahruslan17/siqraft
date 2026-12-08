import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  clearOpencodeHashCache,
  defaultOpencodeBinaryPath,
  resolveOpencodeBinary,
} from './binary.js';
import { AgentError } from './errors.js';

const directories: string[] = [];

afterEach(async () => {
  clearOpencodeHashCache();
  while (directories.length > 0) {
    await rm(directories.pop() ?? '', { recursive: true, force: true });
  }
});

async function temporaryBinary(
  content = 'opencode-test',
): Promise<{ dir: string; path: string; sha256: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'siqraft-binary-'));
  directories.push(dir);
  const path = join(dir, 'opencode');
  await writeFile(path, content);
  const sha256 = createHash('sha256').update(content).digest('hex');
  return { dir, path, sha256 };
}

describe('resolveOpencodeBinary', () => {
  it('accepts a binary that matches the expected digest', async () => {
    const { path, sha256 } = await temporaryBinary();
    await expect(
      resolveOpencodeBinary({ binaryPath: path, binarySha256: sha256 }),
    ).resolves.toEqual({ path, sha256 });
  });

  it('refuses a tampered binary (INV-H3)', async () => {
    const { path } = await temporaryBinary();
    await expect(
      resolveOpencodeBinary({ binaryPath: path, binarySha256: '0'.repeat(64) }),
    ).rejects.toMatchObject({ code: 'agent.binaryTampered' });
  });

  it('reports a missing binary with an installation hint', async () => {
    const { dir } = await temporaryBinary();
    const failure = await resolveOpencodeBinary({ binaryPath: join(dir, 'missing') }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(AgentError);
    expect(failure).toMatchObject({ code: 'agent.binaryMissing' });
    expect(String(failure)).toContain('SIQRAFT_OPENCODE_BIN');
  });

  it('falls back to SIQRAFT_OPENCODE_BIN and to the pinned dev path', async () => {
    const { path, sha256 } = await temporaryBinary();
    await expect(
      resolveOpencodeBinary({
        binarySha256: sha256,
        env: { SIQRAFT_OPENCODE_BIN: path },
      }),
    ).resolves.toMatchObject({ path });

    expect(defaultOpencodeBinaryPath('linux', 'x64')).toContain(
      join('apps', 'desktop', 'build', 'opencode', 'linux-x64', 'opencode'),
    );
  });

  it('reads the pinned digest from a lock file', async () => {
    const { dir, path, sha256 } = await temporaryBinary();
    const lockPath = join(dir, 'opencode.lock.json');
    await writeFile(
      lockPath,
      JSON.stringify({ platforms: { 'linux-x64': { binarySha256: sha256 } } }),
    );
    await expect(
      resolveOpencodeBinary({ binaryPath: path, lockPath, platform: 'linux', arch: 'x64' }),
    ).resolves.toEqual({ path, sha256 });
  });
});
