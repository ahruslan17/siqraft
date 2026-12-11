import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { OPENCODE_BINARY_SHA256, OPENCODE_VERSION } from './opencode-lock.js';

interface LockEntry {
  readonly binary: string;
  readonly binarySha256: string;
  readonly archiveSha256: string;
  readonly url: string;
}

interface Lock {
  readonly version: string;
  readonly platforms: Record<string, LockEntry>;
}

describe('opencode.lock', () => {
  it('matches apps/desktop/opencode.lock.json', async () => {
    const lock = JSON.parse(
      await readFile(
        new URL('../../../../apps/desktop/opencode.lock.json', import.meta.url),
        'utf8',
      ),
    ) as Lock;

    expect(OPENCODE_VERSION).toBe(lock.version);
    for (const [key, entry] of Object.entries(lock.platforms)) {
      expect(OPENCODE_BINARY_SHA256[key], key).toBe(entry.binarySha256);
    }
  });

  it('pins both macOS architectures to the v2.4.6 zip assets', async () => {
    const lock = JSON.parse(
      await readFile(
        new URL('../../../../apps/desktop/opencode.lock.json', import.meta.url),
        'utf8',
      ),
    ) as Lock;

    for (const arch of ['arm64', 'x64']) {
      const key = `darwin-${arch}`;
      const entry = lock.platforms[key];
      if (entry === undefined) {
        throw new Error(`${key} is not pinned in opencode.lock.json`);
      }
      expect(entry.binary, key).toBe('opencode');
      expect(entry.url, key).toBe(
        `https://github.com/anomalyco/opencode/releases/download/v2.4.6/opencode-darwin-${arch}.zip`,
      );
      expect(entry.archiveSha256, key).toMatch(/^[0-9a-f]{64}$/);
      expect(OPENCODE_BINARY_SHA256[key], key).toBe(entry.binarySha256);
    }
  });
});
