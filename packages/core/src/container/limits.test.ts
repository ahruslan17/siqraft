import { deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { readSiq } from './read-siq.js';
import { DEFAULT_LIMITS, SiqReadError, type SiqReadErrorCode } from './types.js';
import { buildZip } from './test-utils.js';
import { encodeUtf8 } from './utf8.js';

function zeros(length: number): Uint8Array {
  return new Uint8Array(length);
}

function expectCode(action: () => unknown, code: SiqReadErrorCode): SiqReadError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(SiqReadError);
    const siqError = error as SiqReadError;
    expect(siqError.code).toBe(code);
    return siqError;
  }
  throw new Error(`Expected SiqReadError ${code}`);
}

describe('readSiq limits (INV-S1)', () => {
  it('exposes the approved defaults', () => {
    expect(DEFAULT_LIMITS).toEqual({
      maxTotalBytes: 1024 * 1024 * 1024,
      maxEntryBytes: 256 * 1024 * 1024,
      maxEntries: 10_000,
      maxRatio: 100,
      ratioMinBytes: 1024 * 1024,
    });
  });

  it('rejects too many entries', () => {
    const zip = buildZip([
      { name: 'content.xml', data: encodeUtf8('<package/>') },
      { name: 'Images/a.png', data: zeros(1) },
      { name: 'Images/b.png', data: zeros(1) },
    ]);
    expectCode(() => readSiq(zip, { maxEntries: 2 }), 'siq.limitEntries');
  });

  it('rejects an entry larger than maxEntryBytes', () => {
    const zip = buildZip([{ name: 'content.xml', data: zeros(100) }]);
    expectCode(() => readSiq(zip, { maxEntryBytes: 10 }), 'siq.limitEntry');
  });

  it('rejects a package larger than maxTotalBytes', () => {
    const zip = buildZip([
      { name: 'content.xml', data: zeros(40) },
      { name: 'Images/a.png', data: zeros(40), method: 0 },
    ]);
    expectCode(() => readSiq(zip, { maxTotalBytes: 60 }), 'siq.limitTotal');
  });

  it('rejects an entry whose compression ratio is too high', () => {
    const zip = buildZip([
      { name: 'content.xml', data: encodeUtf8('<package/>') },
      { name: 'Images/bomb.png', data: zeros(10_000) },
    ]);
    expectCode(() => readSiq(zip, { maxRatio: 100, ratioMinBytes: 100 }), 'siq.limitRatio');
  });

  it('rejects a zip bomb from the declared sizes without inflating it', () => {
    const bomb = deflateSync(zeros(100 * 1024 * 1024), { level: 9 });
    const zip = buildZip([
      { name: 'content.xml', data: encodeUtf8('<package/>') },
      {
        name: 'Images/bomb.png',
        compressed: bomb,
        compressedSize: bomb.byteLength,
        size: 100 * 1024 * 1024,
        crc: 0,
      },
    ]);

    const error = expectCode(() => readSiq(zip), 'siq.limitRatio');
    expect(error.entry).toBe('Images/bomb.png');
  });

  it('rejects a deflate stream that expands past the declared size', () => {
    // The archive declares 1000 bytes, so neither the ratio limit (size is
    // below ratioMinBytes) nor maxEntryBytes fires. Decompression must use a
    // bounded output buffer instead of growing to the real 50 MiB payload.
    const bomb = deflateSync(zeros(50 * 1024 * 1024), { level: 9 });
    const zip = buildZip([
      {
        name: 'content.xml',
        compressed: bomb,
        compressedSize: bomb.byteLength,
        size: 1000,
        crc: 0,
      },
    ]);

    const error = expectCode(() => readSiq(zip), 'siq.corrupt');
    expect(error.entry).toBe('content.xml');
  });
});
