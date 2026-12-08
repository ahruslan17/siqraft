import { readFile } from 'node:fs/promises';

import { createEmptyPackage, createIdGenerator } from '@siqraft/core';
import { describe, expect, it } from 'vitest';

import { coreCodec, readCodecPart } from './index.js';

describe('readCodecPart', () => {
  it('reads a real .siq fixture through core', async () => {
    const bytes = await readFile(new URL('../../../../fixtures/si/test.siq', import.meta.url));
    const result = readCodecPart(bytes);

    expect(result.package.version).toBe(5);
    expect(Array.isArray(result.warnings)).toBe(true);
  });
});

describe('coreCodec', () => {
  it('writes a package that core reads back', () => {
    const pkg = createEmptyPackage(createIdGenerator(), 'Codec round-trip');
    const bytes = coreCodec.write(pkg);

    expect(bytes.byteLength).toBeGreaterThan(0);
    const decoded = coreCodec.read(bytes);
    expect(decoded.package.name).toBe('Codec round-trip');
    expect(decoded.package.version).toBe(5);
  });
});
