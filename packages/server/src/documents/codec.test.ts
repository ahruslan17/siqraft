import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { readCodecPart } from './index.js';

describe('readCodecPart', () => {
  it('reads a real .siq fixture through core', async () => {
    const bytes = await readFile(new URL('../../../../fixtures/si/test.siq', import.meta.url));
    const result = readCodecPart(bytes);

    expect(result.package.version).toBe(5);
    expect(Array.isArray(result.warnings)).toBe(true);
  });
});
