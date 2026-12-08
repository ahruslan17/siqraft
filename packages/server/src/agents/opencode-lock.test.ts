import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { OPENCODE_BINARY_SHA256, OPENCODE_VERSION } from './opencode-lock.js';

interface Lock {
  readonly version: string;
  readonly platforms: Record<string, { readonly binarySha256: string }>;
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
});
