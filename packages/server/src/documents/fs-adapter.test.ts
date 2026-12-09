import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { nodeFsAdapter } from './fs-adapter.js';

describe('nodeFsAdapter', () => {
  it('fsyncs a file and a directory on a real filesystem', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'siqraft-fs-adapter-'));
    try {
      const file = join(directory, 'document.siq');
      const bytes = new Uint8Array([0x53, 0x49, 0x51, 0x00, 0xff]);
      await writeFile(file, bytes);

      await nodeFsAdapter.fsync(file);
      await nodeFsAdapter.fsyncDirectory(directory);

      // `fsync` opens the file for writing, so it must not truncate it.
      expect(new Uint8Array(await readFile(file))).toEqual(bytes);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('does not throw when the directory cannot be fsynced', async () => {
    // Best-effort: rename already made the file visible, so a missing or
    // unsupported directory handle must not fail the save.
    await expect(
      nodeFsAdapter.fsyncDirectory(join(tmpdir(), 'siqraft-missing-dir-does-not-exist')),
    ).resolves.toBeUndefined();
  });
});
