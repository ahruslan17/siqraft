import { deflateSync } from 'fflate';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { MEDIA_CATEGORIES, type RawEntry } from './types.js';
import { DEFAULT_LIMITS } from './types.js';
import { readSiq } from './read-siq.js';
import { parseZip } from './zip.js';
import { sha256Hex } from './sha256.js';
import { computeFileHashes, writePackage } from './write-siq.js';
import type { MediaEntry, Package } from '../model/types.js';
import { createTestPackage } from '../model/test-fixtures.js';
import { childElements, firstChild, parseXml } from '../xml/tree.js';
import { readPackage } from '../xml/read.js';
import { decodeUtf8, encodeUtf8 } from './utf8.js';

function media(name: string, text: string): MediaEntry {
  const data = encodeUtf8(text);
  return { name, size: data.length, data: () => data };
}

function packageWithMedia(): Package {
  const base = createTestPackage();
  return {
    ...base,
    media: {
      Images: [media('b.png', 'image-b'), media('a b.png', 'image-a')],
      Audio: [media('sound.mp3', 'audio')],
      Video: [media('clip.mp4', 'video')],
      Html: [media('page.html', '<html/>')],
    },
  };
}

function rawEntry(name: string, stored: string, method: 0 | 8): RawEntry {
  const data = encodeUtf8(stored);
  const compressed = method === 8 ? deflateSync(data, { level: 6 }) : data;
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return {
    name,
    method,
    compressed,
    crc32: (crc ^ 0xffffffff) >>> 0,
    size: data.length,
  };
}

/** Model content without in-memory node ids. */
function contentModel(pkg: Package): unknown {
  return {
    name: pkg.name,
    version: pkg.version,
    packageId: pkg.packageId,
    restriction: pkg.restriction,
    date: pkg.date,
    publisher: pkg.publisher,
    contactUri: pkg.contactUri,
    difficulty: pkg.difficulty,
    logo: pkg.logo,
    language: pkg.language,
    tags: pkg.tags,
    global: pkg.global,
    info: pkg.info,
    rounds: pkg.rounds.map((round) => ({
      name: round.name,
      type: round.type,
      info: round.info,
      themes: round.themes.map((theme) => ({
        name: theme.name,
        info: theme.info,
        questions: theme.questions.map((question) => ({
          price: question.price,
          type: question.type,
          info: question.info,
          script: question.script,
          params: question.params,
          right: question.right,
          wrong: question.wrong,
        })),
      })),
    })),
  };
}

function comparable(pkg: Package): unknown {
  return {
    content: contentModel(pkg),
    quality: pkg.quality,
    media: Object.fromEntries(
      MEDIA_CATEGORIES.map((category) => [
        category,
        [...pkg.media[category]]
          .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
          .map((entry) => ({ name: entry.name, bytes: [...entry.data()] })),
      ]),
    ),
    unknownEntries: pkg.unknownEntries.map((entry) => ({
      name: entry.name,
      method: entry.method,
      crc32: entry.crc32,
      size: entry.size,
      compressed: [...entry.compressed],
    })),
  };
}

interface CentralEntry {
  name: string;
  method: number;
  flags: number;
  time: number;
  date: number;
}

function centralEntries(bytes: Uint8Array): CentralEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.byteLength - 22;
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const entries: CentralEntry[] = [];
  for (let index = 0; index < count; index++) {
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const time = view.getUint16(offset + 12, true);
    const date = view.getUint16(offset + 14, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLength);
    entries.push({
      name: decodeUtf8(nameBytes, false),
      method,
      flags,
      time,
      date,
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

describe('sha256Hex vectors (NIST)', () => {
  it('hashes the empty string', () => {
    expect(sha256Hex(new Uint8Array(0))).toBe(
      'E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855',
    );
  });

  it('hashes "abc"', () => {
    expect(sha256Hex(encodeUtf8('abc'))).toBe(
      'BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD',
    );
  });

  it('hashes one million "a"', () => {
    expect(sha256Hex(new Uint8Array(1_000_000).fill(0x61))).toBe(
      'CDC76E5C9914FB9281A1C7E284D73E67F1809A48A497200E046D39CCC7112CD0',
    );
  });
});

describe('computeFileHashes (INV-F12)', () => {
  it('covers every media file with an ordinal-sorted Category/name key', () => {
    const pkg = packageWithMedia();
    const hashes = computeFileHashes(pkg);
    expect(hashes.map((hash) => hash.key)).toEqual([
      'Audio/sound.mp3',
      'Html/page.html',
      'Images/a b.png',
      'Images/b.png',
      'Video/clip.mp4',
    ]);
    expect(hashes.every((hash) => /^[0-9A-F]{64}$/.test(hash.sha256))).toBe(true);
  });
});

describe('writePackage', () => {
  it('round-trips through readPackage without losing content or media', () => {
    const pkg = packageWithMedia();
    const { package: read } = readPackage(writePackage(pkg));
    expect(comparable(read)).toEqual(comparable(pkg));
  });

  it('is deterministic (INV-F9)', () => {
    const pkg = packageWithMedia();
    expect(writePackage(pkg)).toEqual(writePackage(pkg));
  });

  it('is deterministic for random media sets (INV-F9, fast-check)', () => {
    const file = fc
      .tuple(
        fc.uniqueArray(fc.stringMatching(/^[A-Za-z0-9 ._-]{0,10}$/), {
          maxLength: 4,
          selector: (name) => name,
        }),
        fc.uint8Array({ maxLength: 32 }),
      )
      .map(([names, bytes]) => ({ names, bytes }));

    fc.assert(
      fc.property(
        fc.record({
          Images: file,
          Audio: file,
          Video: file,
          Html: file,
        }),
        fc.boolean(),
        (generated, quality) => {
          const base = createTestPackage();
          const media: Package['media'] = {
            Images: generated.Images.names.map((name) => ({
              name,
              size: generated.Images.bytes.length,
              data: () => generated.Images.bytes,
            })),
            Audio: generated.Audio.names.map((name) => ({
              name,
              size: generated.Audio.bytes.length,
              data: () => generated.Audio.bytes,
            })),
            Video: generated.Video.names.map((name) => ({
              name,
              size: generated.Video.bytes.length,
              data: () => generated.Video.bytes,
            })),
            Html: generated.Html.names.map((name) => ({
              name,
              size: generated.Html.bytes.length,
              data: () => generated.Html.bytes,
            })),
          };
          const pkg: Package = { ...base, quality, media };
          expect(writePackage(pkg)).toEqual(writePackage(pkg));
        },
      ),
      { numRuns: 20 },
    );
  });

  it('writes service and media entries in the documented order with fixed time', () => {
    const pkg: Package = {
      ...packageWithMedia(),
      unknownEntries: [rawEntry('[Content_Types].xml', '<Types/>', 8)],
    };
    const entries = centralEntries(writePackage(pkg));
    expect(entries.map((entry) => entry.name)).toEqual([
      'content.xml',
      'quality.marker',
      'Images/a%20b.png',
      'Images/b.png',
      'Audio/sound.mp3',
      'Video/clip.mp4',
      'Html/page.html',
      '[Content_Types].xml',
    ]);
    for (const entry of entries) {
      // 1980-01-01 00:00:00 in MS-DOS format.
      expect({ time: entry.time, date: entry.date }).toEqual({ time: 0, date: 0x0021 });
    }
  });

  it('uses deflate for service entries and stored for media (INV-F4)', () => {
    const pkg = packageWithMedia();
    const bytes = writePackage(pkg);
    const entries = parseZip(bytes, DEFAULT_LIMITS);
    for (const entry of entries) {
      if (entry.name === 'content.xml' || entry.name === 'quality.marker') {
        expect(entry.method).toBe(8);
      } else {
        expect(entry.method).toBe(0);
      }
    }
  });

  it('keeps unknown entries byte-for-byte with their original method (INV-F3)', () => {
    const deflated = rawEntry('custom/deflated.bin', 'deflated payload', 8);
    const stored = rawEntry('stored.bin', 'stored payload', 0);
    const pkg: Package = { ...packageWithMedia(), unknownEntries: [deflated, stored] };
    const read = parseZip(writePackage(pkg), DEFAULT_LIMITS);

    for (const original of [deflated, stored]) {
      const written = read.find((entry) => entry.name === original.name);
      expect(written).toBeDefined();
      expect(written?.method).toBe(original.method);
      expect(written?.compressed).toEqual(original.compressed);
      expect(written?.crc32).toBe(original.crc32);
      expect(written?.size).toBe(original.size);
    }
  });

  it('sets the UTF-8 flag only for non-ASCII entry names', () => {
    const pkg: Package = {
      ...createTestPackage(),
      unknownEntries: [rawEntry('plain.txt', 'x', 0), rawEntry('кириллица.txt', 'y', 0)],
    };
    const entries = centralEntries(writePackage(pkg));
    const plain = entries.find((entry) => entry.name === 'plain.txt');
    const nonAscii = entries.find((entry) => entry.name === 'кириллица.txt');
    expect(plain?.flags).toBe(0);
    expect(nonAscii?.flags).toBe(0x0800);
  });

  it('writes hashes that match an independent recomputation (INV-F12)', () => {
    const pkg = packageWithMedia();
    const bytes = writePackage(pkg);
    const contentXml = readSiq(bytes).contentXml;
    const root = parseXml(contentXml);
    const files = firstChild(root, 'files');
    const written = childElements(files ?? root, 'file').map((file) => ({
      key: file.attributes.get('name') ?? '',
      sha256: file.attributes.get('hash') ?? '',
    }));
    expect(written).toEqual(computeFileHashes(pkg));
  });

  it('rejects an archive whose entry count reaches the ZIP64 marker (0xffff)', () => {
    // content.xml + quality.marker + unknown entries. 0xfffd unknowns make the
    // EOCD count 0xffff, which the reader treats as ZIP64.
    const atLimit: RawEntry[] = Array.from({ length: 0xfffd }, (_, index) =>
      rawEntry(`entry-${index}.bin`, '', 0),
    );
    expect(() => writePackage({ ...createTestPackage(), unknownEntries: atLimit })).toThrowError(
      /ZIP32/,
    );

    // One entry fewer is still readable: EOCD count 0xfffe.
    const belowLimit: RawEntry[] = Array.from({ length: 0xfffc }, (_, index) =>
      rawEntry(`entry-${index}.bin`, '', 0),
    );
    const bytes = writePackage({ ...createTestPackage(), unknownEntries: belowLimit });
    const eocd = bytes.byteLength - 22;
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint16(eocd + 10, true)).toBe(0xfffe);
  });

  it('writes category media entries with escaped names (INV-F5)', () => {
    const pkg = createTestPackage();
    const entries = centralEntries(
      writePackage({ ...pkg, media: { ...pkg.media, Images: [media('a b#c.png', 'x')] } }),
    );
    expect(entries.map((entry) => entry.name)).toContain('Images/a%20b#c.png');
  });
});
