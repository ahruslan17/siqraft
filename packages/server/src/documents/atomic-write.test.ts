import { describe, expect, it } from 'vitest';

import { RENAME_ATTEMPTS, RENAME_RETRY_DELAY_MS, renameWithRetry } from './atomic-write.js';
import type { FsAdapter } from './fs-adapter.js';

function busy(): NodeJS.ErrnoException {
  return Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
}

function fakeFs(rename: FsAdapter['rename']): FsAdapter {
  return {
    readFile: () => Promise.resolve(new Uint8Array()),
    writeFile: () => Promise.resolve(),
    rename,
    fsync: () => Promise.resolve(),
    fsyncDirectory: () => Promise.resolve(),
    stat: () => Promise.resolve(undefined),
    unlink: () => Promise.resolve(),
    mkdir: () => Promise.resolve(),
  };
}

describe('renameWithRetry', () => {
  it('retries EBUSY on Windows with the configured pause and then succeeds', async () => {
    const delays: number[] = [];
    let calls = 0;
    const fs = fakeFs(() => {
      calls += 1;
      return calls < RENAME_ATTEMPTS ? Promise.reject(busy()) : Promise.resolve();
    });

    await renameWithRetry(fs, 'tmp', 'target', {
      platform: 'win32',
      sleep: (ms) => {
        delays.push(ms);
        return Promise.resolve();
      },
    });

    expect(calls).toBe(RENAME_ATTEMPTS);
    expect(delays).toEqual([RENAME_RETRY_DELAY_MS, RENAME_RETRY_DELAY_MS]);
  });

  it('gives up after the last attempt and surfaces EBUSY', async () => {
    const delays: number[] = [];
    let calls = 0;
    const fs = fakeFs(() => {
      calls += 1;
      return Promise.reject(busy());
    });

    await expect(
      renameWithRetry(fs, 'tmp', 'target', {
        platform: 'win32',
        sleep: (ms) => {
          delays.push(ms);
          return Promise.resolve();
        },
      }),
    ).rejects.toMatchObject({ code: 'EBUSY' });

    expect(calls).toBe(RENAME_ATTEMPTS);
    expect(delays).toHaveLength(RENAME_ATTEMPTS - 1);
  });

  it('does not retry errors that cannot be fixed by waiting', async () => {
    let calls = 0;
    const fs = fakeFs(() => {
      calls += 1;
      return Promise.reject(Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }));
    });

    await expect(renameWithRetry(fs, 'tmp', 'target', { platform: 'win32' })).rejects.toMatchObject(
      { code: 'ENOENT' },
    );
    expect(calls).toBe(1);
  });

  it('does not retry on POSIX where EBUSY is not a sharing violation', async () => {
    let calls = 0;
    const fs = fakeFs(() => {
      calls += 1;
      return Promise.reject(busy());
    });

    await expect(renameWithRetry(fs, 'tmp', 'target', { platform: 'linux' })).rejects.toMatchObject(
      { code: 'EBUSY' },
    );
    expect(calls).toBe(1);
  });
});
