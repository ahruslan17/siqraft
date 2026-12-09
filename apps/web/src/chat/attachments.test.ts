import { describe, expect, it } from 'vitest';

import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_EDGE,
  attachmentMime,
  fitEdge,
  formatAttachmentSize,
  planImage,
  prepareAttachment,
  type AttachmentIo,
} from './attachments.js';

const PNG = 'image/png';

function facts(
  overrides: Partial<Parameters<typeof planImage>[0]> = {},
): Parameters<typeof planImage>[0] {
  return { name: 'photo.png', mimeType: PNG, size: 1024, width: 640, height: 480, ...overrides };
}

function fakeIo(
  size: { readonly width: number; readonly height: number } | null = { width: 100, height: 100 },
): AttachmentIo & { encoded: number[] } {
  const encoded: number[] = [];
  return {
    encoded,
    readSize: () => Promise.resolve(size),
    encode: (_blob, _width, _height, quality) => {
      encoded.push(quality);
      return Promise.resolve(new Blob(['encoded'], { type: 'image/webp' }));
    },
    toBase64: () => Promise.resolve('QUJD'),
    createUrl: () => 'blob:preview',
  };
}

function fileOf(bytes: number, type = PNG, name = 'photo.png'): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

describe('attachment planning', () => {
  it('scales the longer side down to 2000 px and keeps the ratio', () => {
    expect(MAX_ATTACHMENT_EDGE).toBe(2000);
    expect(fitEdge(4000, 2000)).toEqual({ width: 2000, height: 1000 });
    expect(fitEdge(1000, 4000)).toEqual({ width: 500, height: 2000 });
    expect(fitEdge(1000, 800)).toEqual({ width: 1000, height: 800 });
    expect(fitEdge(0, 0)).toEqual({ width: 1, height: 1 });
  });

  it('keeps a small png and rejects formats the chat does not accept', () => {
    expect(planImage(facts())).toEqual({ action: 'keep', mimeType: PNG });
    expect(planImage(facts({ mimeType: 'image/avif', name: 'photo.avif' }))).toEqual({
      action: 'reject',
      problem: { reason: 'unsupported', name: 'photo.avif' },
    });
    expect(planImage(facts({ mimeType: 'application/pdf', name: 'doc.pdf' }))).toMatchObject({
      action: 'reject',
      problem: { reason: 'unsupported' },
    });
  });

  it('derives the mime from the name when the browser sends none', () => {
    expect(attachmentMime('', 'scan.JPEG')).toBe('image/jpeg');
    expect(attachmentMime('', 'no-extension')).toBeNull();
    expect(attachmentMime(PNG, 'photo.gif')).toBe(PNG);
  });

  it('shrinks by edge or by size, but never a gif', () => {
    expect(planImage(facts({ width: 2400, height: 100 }))).toEqual({
      action: 'compress',
      width: 2000,
      height: 83,
    });
    expect(planImage(facts({ size: MAX_ATTACHMENT_BYTES + 1 }))).toMatchObject({
      action: 'compress',
    });
    expect(
      planImage(facts({ mimeType: 'image/gif', name: 'anim.gif', width: 0, height: 0 })),
    ).toEqual({ action: 'keep', mimeType: 'image/gif' });
    expect(
      planImage(
        facts({
          mimeType: 'image/gif',
          name: 'big.gif',
          size: MAX_ATTACHMENT_BYTES + 1,
          width: 0,
          height: 0,
        }),
      ),
    ).toEqual({ action: 'reject', problem: { reason: 'gifTooLarge', name: 'big.gif' } });
  });

  it('rejects empty and undecodable files', () => {
    expect(planImage(facts({ size: 0 }))).toMatchObject({
      action: 'reject',
      problem: { reason: 'empty' },
    });
    expect(planImage(facts({ width: 0 }))).toMatchObject({
      action: 'reject',
      problem: { reason: 'corrupt' },
    });
  });

  it('formats sizes for the hover title', () => {
    expect(formatAttachmentSize(900)).toBe('900 B');
    expect(formatAttachmentSize(4096)).toBe('4 KB');
  });
});

describe('prepareAttachment', () => {
  it('sends a small png unchanged', async () => {
    const io = fakeIo();
    const prepared = await prepareAttachment(fileOf(16), 'a1', io);
    expect(prepared).toMatchObject({
      id: 'a1',
      name: 'photo.png',
      mimeType: PNG,
      base64: 'QUJD',
      url: 'blob:preview',
    });
    expect(io.encoded).toEqual([]);
  });

  it('re-encodes a wide image and keeps the compressed bytes', async () => {
    const io = fakeIo({ width: 4000, height: 1000 });
    const prepared = await prepareAttachment(fileOf(2 * MAX_ATTACHMENT_BYTES), 'a2', io);
    expect(prepared).toMatchObject({ mimeType: 'image/webp', size: 7 });
    expect(io.encoded).toEqual([0.9]);
  });

  it('tries lower quality when the first encode is still too large', async () => {
    const encoded: number[] = [];
    const io: AttachmentIo = {
      readSize: () => Promise.resolve({ width: 4000, height: 3000 }),
      encode: (_blob, _width, _height, quality) => {
        encoded.push(quality);
        const size = quality === 0.9 ? MAX_ATTACHMENT_BYTES + 1 : 512;
        return Promise.resolve(new Blob([new Uint8Array(size)], { type: 'image/webp' }));
      },
      toBase64: () => Promise.resolve('QUJD'),
      createUrl: () => 'blob:preview',
    };
    const prepared = await prepareAttachment(fileOf(1024), 'a3', io);
    expect(prepared).toMatchObject({ mimeType: 'image/webp', size: 512 });
    expect(encoded).toEqual([0.9, 0.8]);
  });

  it('reports a gif that cannot be compressed as too large', async () => {
    const io = fakeIo();
    const gif = new File([new Uint8Array(MAX_ATTACHMENT_BYTES + 1)], 'anim.gif', {
      type: 'image/gif',
    });
    await expect(prepareAttachment(gif, 'a4', io)).resolves.toEqual({
      reason: 'gifTooLarge',
      name: 'anim.gif',
    });
  });

  it('reports an undecodable image instead of sending broken bytes', async () => {
    const io = fakeIo(null);
    await expect(prepareAttachment(fileOf(16), 'a5', io)).resolves.toMatchObject({
      reason: 'corrupt',
    });
  });
});
