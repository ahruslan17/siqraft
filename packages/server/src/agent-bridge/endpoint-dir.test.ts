import { chmod, mkdir, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { prepareEndpointDirectory, type BridgeEndpoint } from './endpoint.js';

const uid = process.getuid?.() ?? 0;

/** The shared-directory checks are POSIX-only (mode and ownership). */
describe.skipIf(process.platform === 'win32')('prepareEndpointDirectory', () => {
  const roots: string[] = [];

  async function base(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-endpoint-dir-'));
    roots.push(dir);
    return dir;
  }

  function sharedEndpoint(dir: string): BridgeEndpoint {
    return { path: join(dir, 'mcp-test.sock'), namedPipe: false, dir, sharedDir: true };
  }

  afterEach(async () => {
    while (roots.length > 0) {
      const dir = roots.pop();
      if (dir !== undefined) {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });

  it('creates a private shared directory', async () => {
    const dir = join(await base(), `siqraft-${uid}`);

    await prepareEndpointDirectory(sharedEndpoint(dir), { uid });

    const stats = await stat(dir);
    expect(stats.isDirectory()).toBe(true);
    expect(stats.mode & 0o777).toBe(0o700);
  });

  it('accepts an existing private directory', async () => {
    const dir = join(await base(), 'existing');
    await mkdir(dir, { mode: 0o700 });
    await chmod(dir, 0o700);

    await expect(prepareEndpointDirectory(sharedEndpoint(dir), { uid })).resolves.toBeUndefined();
  });

  it('rejects a directory other users can access', async () => {
    const dir = join(await base(), 'open');
    await mkdir(dir);
    await chmod(dir, 0o755);

    await expect(prepareEndpointDirectory(sharedEndpoint(dir), { uid })).rejects.toThrow(
      /allow other users/u,
    );
  });

  it('rejects a symbolic link', async () => {
    const root = await base();
    const target = join(root, 'target');
    await mkdir(target);
    const dir = join(root, 'link');
    await symlink(target, dir);

    await expect(prepareEndpointDirectory(sharedEndpoint(dir), { uid })).rejects.toThrow(
      /symbolic link/u,
    );
  });

  it('rejects a directory owned by another user', async () => {
    const dir = join(await base(), 'foreign');
    await mkdir(dir, { mode: 0o700 });
    await chmod(dir, 0o700);

    await expect(prepareEndpointDirectory(sharedEndpoint(dir), { uid: uid + 1 })).rejects.toThrow(
      /belongs to uid/u,
    );
  });

  it('rejects a regular file', async () => {
    const dir = join(await base(), 'file');
    await writeFile(dir, 'not a directory');

    await expect(prepareEndpointDirectory(sharedEndpoint(dir), { uid })).rejects.toThrow(
      /not a directory/u,
    );
  });

  it('creates a nested data directory without the shared checks', async () => {
    const dir = join(await base(), 'data', 'run');

    await prepareEndpointDirectory({ path: join(dir, 'mcp-test.sock'), namedPipe: false, dir });

    expect((await stat(dir)).isDirectory()).toBe(true);
  });
});
