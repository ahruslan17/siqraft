import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { AgentProfiles, CustomProfileStore, detectAgent } from './profiles.js';

const directories: string[] = [];

afterEach(async () => {
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory !== undefined) {
      await rm(directory, { recursive: true, force: true });
    }
  }
});

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'siqraft-profiles-'));
  directories.push(directory);
  return directory;
}

async function fakeCommand(directory: string, name: string, body: string): Promise<string> {
  const path = join(directory, name);
  await writeFile(path, `#!/bin/sh\n${body}\n`, 'utf8');
  await chmod(path, 0o755);
  return path;
}

function pathWith(directory: string): NodeJS.ProcessEnv {
  return { PATH: `${directory}:${process.env['PATH'] ?? ''}` };
}

// The fixture commands are POSIX shell scripts made executable with chmod;
// creating an equivalent launcher on Windows is separate work.
describe('detectAgent', () => {
  it.skipIf(process.platform === 'win32')(
    'finds a command in PATH and reads its version',
    async () => {
      const directory = await temporaryDirectory();
      await fakeCommand(directory, 'fake-acp', 'echo "fake-acp 1.2.3"');

      const result = await detectAgent(
        { command: 'fake-acp', args: ['--version'] },
        { env: pathWith(directory) },
      );

      expect(result).toEqual({ installed: true, version: 'fake-acp 1.2.3' });
    },
  );

  it('reports a missing command without throwing', async () => {
    const result = await detectAgent({ command: 'siqraft-no-such-agent' });

    expect(result.installed).toBe(false);
    expect(result.error).toBe('notFound');
  });

  it.skipIf(process.platform === 'win32')(
    'kills a detection command that exceeds the timeout',
    async () => {
      const directory = await temporaryDirectory();
      await fakeCommand(directory, 'slow-acp', 'sleep 5');

      const result = await detectAgent(
        { command: 'slow-acp', args: [] },
        { env: pathWith(directory), timeoutMs: 50 },
      );

      expect(result).toEqual({ installed: false, error: 'timeout' });
    },
  );

  it.skipIf(process.platform === 'win32')(
    'keeps a command that exits non-zero as installed but without a version',
    async () => {
      const directory = await temporaryDirectory();
      await fakeCommand(directory, 'broken-acp', 'exit 7');

      const result = await detectAgent(
        { command: 'broken-acp', args: [] },
        { env: pathWith(directory) },
      );

      expect(result).toEqual({ installed: true, error: 'exited with code 7' });
    },
  );
});

describe('CustomProfileStore', () => {
  it('saves only name, command and args and loads them back', async () => {
    const directory = await temporaryDirectory();
    const store = new CustomProfileStore(directory);

    const saved = await store.save({
      name: 'My agent',
      command: 'my-agent',
      args: ['--acp'],
    });

    expect(saved).toEqual({
      id: 'custom:My agent',
      title: 'My agent',
      command: 'my-agent',
      args: ['--acp'],
    });

    const raw = JSON.parse(await readFile(join(directory, 'agents.json'), 'utf8')) as unknown;
    expect(raw).toEqual([{ name: 'My agent', command: 'my-agent', args: ['--acp'] }]);
    expect(JSON.stringify(raw)).not.toContain('env');

    await expect(store.load()).resolves.toEqual([saved]);
  });

  it('replaces a custom profile with the same name', async () => {
    const directory = await temporaryDirectory();
    const store = new CustomProfileStore(directory);

    await store.save({ name: 'Local', command: 'first', args: [] });
    await store.save({ name: 'Local', command: 'second', args: ['--acp'] });

    await expect(store.load()).resolves.toEqual([
      { id: 'custom:Local', title: 'Local', command: 'second', args: ['--acp'] },
    ]);
  });

  it('rejects a profile without a name or command', async () => {
    const directory = await temporaryDirectory();
    const store = new CustomProfileStore(directory);

    await expect(store.save({ name: ' ', command: 'run' })).rejects.toThrow();
    await expect(store.save({ name: 'Name', command: '' })).rejects.toThrow();
  });

  it('catalogs built-in profiles together with custom ones', async () => {
    const directory = await temporaryDirectory();
    const profiles = new AgentProfiles({ dataDir: directory });
    await profiles.saveCustom({ name: 'Local', command: 'local-acp', args: [] });

    const all = await profiles.all();

    expect(all.some((profile) => profile.id === 'claude-code')).toBe(true);
    expect(all.some((profile) => profile.id === 'custom:Local')).toBe(true);
  });
});
