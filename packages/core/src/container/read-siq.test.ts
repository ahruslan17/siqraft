import { deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { readSiq } from './read-siq.js';
import type { SiqReadErrorCode } from './types.js';
import { SiqReadError } from './types.js';
import { buildZip, markAsZip64, type ZipEntrySpec } from './test-utils.js';
import { decodeUtf8, encodeUtf8 } from './utf8.js';

function bytes(value: string): Uint8Array {
  return encodeUtf8(value);
}

function contentXml(value = '<package/>'): ZipEntrySpec {
  return { name: 'content.xml', data: bytes(value) };
}

function expectCode(action: () => unknown, code: SiqReadErrorCode): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(SiqReadError);
    expect((error as SiqReadError).code).toBe(code);
    return;
  }
  throw new Error(`Expected SiqReadError ${code}`);
}

describe('readSiq service entries', () => {
  it('reads content.xml without touching its bytes', () => {
    const bomXml = new Uint8Array([0xef, 0xbb, 0xbf, ...bytes('<package/>')]);
    const raw = readSiq(buildZip([{ name: 'content.xml', data: bomXml }]));
    expect(raw.contentXml).toEqual(bomXml);
    expect(raw.quality).toBe(false);
    expect(raw.authorsXml).toBeUndefined();
    expect(raw.sourcesXml).toBeUndefined();
  });

  it('reads v4 authors and sources', () => {
    const raw = readSiq(
      buildZip([
        contentXml(),
        { name: 'Texts/authors.xml', data: bytes('<authors/>') },
        { name: 'Texts/sources.xml', data: bytes('<sources/>') },
        { name: 'quality.marker', data: new Uint8Array(0) },
      ]),
    );
    expect(decodeUtf8(raw.authorsXml ?? new Uint8Array(0), false)).toBe('<authors/>');
    expect(decodeUtf8(raw.sourcesXml ?? new Uint8Array(0), false)).toBe('<sources/>');
    expect(raw.quality).toBe(true);
  });

  it('treats quality.marker as present even when its content is not read', () => {
    const raw = readSiq(
      buildZip([contentXml(), { name: 'quality.marker', data: bytes('ignored') }]),
    );
    expect(raw.quality).toBe(true);
  });

  it('requires content.xml', () => {
    expectCode(
      () => readSiq(buildZip([{ name: 'Images/a.png', data: bytes('x') }])),
      'siq.notAPackage',
    );
  });

  it('rejects bytes that are not a ZIP archive', () => {
    expectCode(() => readSiq(new Uint8Array([1, 2, 3, 4])), 'siq.notZip');
  });

  it('rejects ZIP64 archives', () => {
    const zip = markAsZip64(buildZip([contentXml()]));
    expectCode(() => readSiq(zip), 'siq.zip64Unsupported');
  });

  it('rejects encrypted entries', () => {
    expectCode(
      () => readSiq(buildZip([{ name: 'content.xml', data: bytes('<x/>'), flags: 0x0801 }])),
      'siq.encrypted',
    );
  });

  it('rejects unsupported compression methods', () => {
    expectCode(
      () => readSiq(buildZip([{ name: 'content.xml', data: bytes('<x/>'), method: 12 }])),
      'siq.unsupportedMethod',
    );
  });

  it('rejects entries whose CRC-32 does not match', () => {
    expectCode(
      () => readSiq(buildZip([{ name: 'content.xml', data: bytes('<x/>'), crc: 0 }])),
      'siq.crcMismatch',
    );
  });
});

describe('readSiq media classification', () => {
  it('reads stored and deflated media', () => {
    const image = bytes('stored-image');
    const audio = bytes('deflated-audio');
    const raw = readSiq(
      buildZip([
        contentXml(),
        { name: 'Images/a.png', data: image, method: 0 },
        { name: 'Audio/a.mp3', data: audio, method: 8 },
      ]),
    );

    const imageFile = raw.media.get('Images')?.get('a.png');
    const audioFile = raw.media.get('Audio')?.get('a.mp3');
    expect(imageFile?.entry.method).toBe(0);
    expect(audioFile?.entry.method).toBe(8);
    expect(imageFile?.data()).toEqual(image);
    expect(audioFile?.data()).toEqual(audio);
    expect(raw.unknown).toHaveLength(0);
  });

  it('caches decompressed media bytes', () => {
    const raw = readSiq(buildZip([contentXml(), { name: 'Images/a.png', data: bytes('image') }]));
    const mediaFile = raw.media.get('Images')?.get('a.png');
    expect(mediaFile?.data()).toBe(mediaFile?.data());
  });

  it('decodes percent-escaped media names', () => {
    const raw = readSiq(
      buildZip([
        contentXml(),
        { name: 'Video/videoplayback%20(8)_2%20(1).mp4', data: bytes('v'), method: 0 },
      ]),
    );
    const video = raw.media.get('Video');
    expect([...(video?.keys() ?? [])]).toEqual(['videoplayback (8)_2 (1).mp4']);
    expect(video?.get('videoplayback (8)_2 (1).mp4')?.data()).toEqual(bytes('v'));
  });

  it('keeps the last duplicate media entry and warns', () => {
    const raw = readSiq(
      buildZip([
        contentXml(),
        { name: 'Images/a.png', data: bytes('first'), method: 0 },
        { name: 'Images/a.png', data: bytes('second'), method: 0 },
      ]),
    );
    expect(raw.media.get('Images')?.size).toBe(1);
    expect(raw.media.get('Images')?.get('a.png')?.data()).toEqual(bytes('second'));
    expect(raw.warnings).toContainEqual({ code: 'media.duplicateEntry', entry: 'Images/a.png' });
  });
});

describe('readSiq unknown entries', () => {
  it('keeps [Content_Types].xml as an unknown entry without warnings', () => {
    const raw = readSiq(
      buildZip([contentXml(), { name: '[Content_Types].xml', data: bytes('<ct/>') }]),
    );
    expect(raw.unknown.map((entry) => entry.name)).toEqual(['[Content_Types].xml']);
    expect(raw.warnings).toEqual([]);
  });

  it('preserves compressed bytes and method of unknown entries', () => {
    const payload = bytes('binary payload '.repeat(10));
    const zip = buildZip([contentXml(), { name: 'data/blob.bin', data: payload, method: 8 }]);
    const raw = readSiq(zip);
    const entry = raw.unknown[0];
    expect(entry?.name).toBe('data/blob.bin');
    expect(entry?.method).toBe(8);
    expect(entry?.compressed).toEqual(deflateSync(payload));
    expect(raw.warnings).toEqual([]);
  });

  it('marks nested media paths as unknown and warns', () => {
    const raw = readSiq(
      buildZip([contentXml(), { name: 'Images/sub/a.png', data: bytes('nested') }]),
    );
    expect(raw.media.get('Images')?.size).toBe(0);
    expect(raw.unknown[0]?.name).toBe('Images/sub/a.png');
    expect(raw.warnings).toContainEqual({ code: 'entry.nested', entry: 'Images/sub/a.png' });
  });

  it.each(['Images/../evil.png', 'Images\\evil.png', '/absolute.png', 'C:/evil.png'])(
    'marks unsafe name %s as unknown and warns',
    (name) => {
      const raw = readSiq(buildZip([contentXml(), { name, data: bytes('unsafe') }]));
      expect(raw.media.get('Images')?.size).toBe(0);
      expect(raw.unknown[0]?.name).toBe(name);
      expect(raw.warnings).toContainEqual({ code: 'entry.unsafeName', entry: name });
    },
  );
});
