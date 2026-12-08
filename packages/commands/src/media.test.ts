import { createServer, type Server } from 'node:http';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { FileBackend } from './backend.js';
import { commandRegistry } from './registry.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));
const VIDEO = 'videoplayback (8)_2 (1).mp4';
const IMAGE_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

type Body = Uint8Array | string;

interface Route {
  readonly status?: number;
  readonly headers?: Record<string, string>;
  readonly body?: Body;
}

let server: Server;
let baseUrl: string;
const directories: string[] = [];

const tooLargeBytes = new Uint8Array(1024 * 1024 + 1);

const routes: Readonly<Record<string, Route>> = {
  '/pic.png': { headers: { 'content-type': 'image/png' }, body: IMAGE_BYTES },
  '/redirect-ok': { status: 302, headers: { location: '/pic.png' } },
  '/redirect-loop': { status: 302, headers: { location: '/redirect-loop' } },
  '/redirect-file': { status: 302, headers: { location: 'file:///etc/passwd' } },
  '/download': {
    headers: {
      'content-type': 'application/octet-stream',
      'content-disposition': "attachment; filename*=UTF-8''from%20header.png",
    },
    body: IMAGE_BYTES,
  },
  '/typed': { headers: { 'content-type': 'image/gif' }, body: IMAGE_BYTES },
  '/too-big.png': { headers: { 'content-type': 'image/png' }, body: tooLargeBytes },
  '/missing': { status: 404, body: 'not found' },
};

beforeAll(async () => {
  server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0] ?? '/';
    const route = routes[path];
    if (route === undefined) {
      response.writeHead(404);
      response.end('not found');
      return;
    }
    const body = route.body ?? '';
    response.writeHead(route.status ?? 200, {
      ...route.headers,
      ...(typeof body === 'string'
        ? { 'content-length': String(Buffer.byteLength(body)) }
        : { 'content-length': String(body.byteLength) }),
    });
    response.end(body);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        throw new Error('The test server did not expose a TCP port.');
      }
      baseUrl = `http://127.0.0.1:${String(address.port)}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    });
  });
});

afterEach(() => {
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory !== undefined) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

function workspace(): { readonly directory: string; readonly file: string } {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-media-'));
  directories.push(directory);
  const file = join(directory, 'pack.siq');
  copyFileSync(FIXTURE, file);
  return { directory, file };
}

async function run(
  id: string,
  params: unknown,
  backend: FileBackend,
): Promise<Record<string, unknown>> {
  const definition = commandRegistry.get(id);
  if (definition === undefined) {
    throw new Error(`Unknown command: ${id}`);
  }
  return await commandRegistry.run(definition, backend, params);
}

function localPng(directory: string, name = 'photo.png'): string {
  const path = join(directory, name);
  writeFileSync(path, IMAGE_BYTES);
  return path;
}

function entryBytes(
  backend: FileBackend,
  category: 'Images' | 'Audio' | 'Video' | 'Html',
  name: string,
): Uint8Array {
  const entry = backend.pkg.media[category].find((candidate) => candidate.name === name);
  expect(entry, `${category}/${name}`).toBeDefined();
  return entry!.data();
}

describe('media add', () => {
  it('adds a local file and infers the category from its extension', async () => {
    const { directory, file } = workspace();
    const backend = FileBackend.open({ file });

    const result = await run('media add', { source: localPng(directory) }, backend);

    expect(result).toMatchObject({
      kind: 'mutation',
      created: { category: 'Images', name: 'photo.png' },
    });
    expect(result['hint']).toContain('question set-content');
    expect(entryBytes(backend, 'Images', 'photo.png')).toEqual(IMAGE_BYTES);
  });

  it('uses --category and --name when the extension cannot decide', async () => {
    const { directory, file } = workspace();
    const source = join(directory, 'payload');
    writeFileSync(source, IMAGE_BYTES);
    const backend = FileBackend.open({ file });

    const result = await run('media add', { source, category: 'Html', name: 'page.html' }, backend);

    expect(result).toMatchObject({ created: { category: 'Html', name: 'page.html' } });
  });

  it('reports an unknown category instead of guessing', async () => {
    const { directory, file } = workspace();
    const source = join(directory, 'payload');
    writeFileSync(source, IMAGE_BYTES);
    const backend = FileBackend.open({ file });

    await expect(run('media add', { source }, backend)).rejects.toMatchObject({
      code: 'media.category',
    });
  });

  it('returns io.ENOENT for a missing local file', async () => {
    const { directory, file } = workspace();
    const backend = FileBackend.open({ file });

    await expect(
      run('media add', { source: join(directory, 'absent.png') }, backend),
    ).rejects.toMatchObject({ code: 'io.ENOENT', exitCode: 3 });
  });

  it('downloads an http URL and infers the category from the extension', async () => {
    const { file } = workspace();
    const backend = FileBackend.open({ file });

    const result = await run('media add', { source: `${baseUrl}/pic.png` }, backend);

    expect(result).toMatchObject({ created: { category: 'Images', name: 'pic.png' } });
    expect(entryBytes(backend, 'Images', 'pic.png')).toEqual(IMAGE_BYTES);
  });

  it('follows redirects and keeps the final URL name', async () => {
    const { file } = workspace();
    const backend = FileBackend.open({ file });

    const result = await run('media add', { source: `${baseUrl}/redirect-ok` }, backend);

    expect(result).toMatchObject({ created: { category: 'Images', name: 'pic.png' } });
  });

  it('takes the name from Content-Disposition and the category from its extension', async () => {
    const { file } = workspace();
    const backend = FileBackend.open({ file });

    const result = await run('media add', { source: `${baseUrl}/download` }, backend);

    expect(result).toMatchObject({
      created: { category: 'Images', name: 'from header.png' },
    });
  });

  it('falls back to the Content-Type when the URL has no extension', async () => {
    const { file } = workspace();
    const backend = FileBackend.open({ file });

    const result = await run('media add', { source: `${baseUrl}/typed` }, backend);

    expect(result).toMatchObject({ created: { category: 'Images', name: 'typed' } });
  });

  it('rejects a download larger than the category limit', async () => {
    const { file } = workspace();
    const backend = FileBackend.open({ file });

    await expect(
      run('media add', { source: `${baseUrl}/too-big.png` }, backend),
    ).rejects.toMatchObject({ code: 'media.tooLarge' });
  });

  it('rejects an HTTP error', async () => {
    const { file } = workspace();
    const backend = FileBackend.open({ file });

    await expect(run('media add', { source: `${baseUrl}/missing` }, backend)).rejects.toMatchObject(
      { code: 'media.httpStatus', exitCode: 3 },
    );
  });

  it('stops after five redirects', async () => {
    const { file } = workspace();
    const backend = FileBackend.open({ file });

    await expect(
      run('media add', { source: `${baseUrl}/redirect-loop` }, backend),
    ).rejects.toMatchObject({ code: 'media.redirects' });
  });

  it('rejects non-http schemes and redirects to them', async () => {
    const { file } = workspace();
    const backend = FileBackend.open({ file });

    await expect(
      run('media add', { source: 'ftp://example.com/pic.png' }, backend),
    ).rejects.toMatchObject({ code: 'media.urlScheme' });
    await expect(
      run('media add', { source: 'data:image/png;base64,AAAA' }, backend),
    ).rejects.toMatchObject({ code: 'media.urlScheme' });
    await expect(
      run('media add', { source: `${baseUrl}/redirect-file` }, backend),
    ).rejects.toMatchObject({ code: 'media.urlScheme' });
  });
});

describe('media rename, remove and get', () => {
  it('renames by name without --category and keeps the bytes', async () => {
    const { directory, file } = workspace();
    const backend = FileBackend.open({ file });
    await run('media add', { source: localPng(directory) }, backend);

    const result = await run(
      'media rename',
      { name: 'photo.png', newName: 'renamed.png' },
      backend,
    );

    expect(result.kind).toBe('mutation');
    expect(backend.pkg.media.Images.map((entry) => entry.name)).toContain('renamed.png');
    expect(backend.pkg.media.Images.map((entry) => entry.name)).not.toContain('photo.png');
    expect(entryBytes(backend, 'Images', 'renamed.png')).toEqual(IMAGE_BYTES);
  });

  it('refuses to remove a used file and lists the referencing paths', async () => {
    const { directory, file } = workspace();
    const backend = FileBackend.open({ file });
    await run('media add', { source: localPng(directory) }, backend);
    await run(
      'question set-content',
      { ref: 'r1.t1.q1', order: [{ flag: '--image', value: 'photo.png' }] },
      backend,
    );

    let inUse: unknown;
    try {
      await run('media remove', { name: 'photo.png' }, backend);
    } catch (error) {
      inUse = error;
    }
    expect(inUse).toMatchObject({ code: 'media.inUse' });
    expect(String(inUse)).toContain('r1.t1.q1');
    expect(backend.pkg.media.Images.map((entry) => entry.name)).toContain('photo.png');

    const forced = await run('media remove', { name: 'photo.png', force: true }, backend);
    expect(forced.kind).toBe('mutation');
    expect(backend.pkg.media.Images.map((entry) => entry.name)).not.toContain('photo.png');
  });

  it('writes media bytes to --out and streams them with --out -', async () => {
    const { directory, file } = workspace();
    const backend = FileBackend.open({ file });
    await run('media add', { source: localPng(directory) }, backend);

    const out = join(directory, 'copy.png');
    const result = await run('media get', { name: 'photo.png', out }, backend);
    expect(result).toMatchObject({ kind: 'text' });
    expect(new Uint8Array(readFileSync(out))).toEqual(IMAGE_BYTES);

    const streamed = await run('media get', { name: 'photo.png', out: '-' }, backend);
    expect(streamed['bytes']).toEqual(IMAGE_BYTES);
  });

  it('reports a missing media file', async () => {
    const { directory, file } = workspace();
    const backend = FileBackend.open({ file });

    await expect(
      run('media get', { name: 'absent.png', out: join(directory, 'x') }, backend),
    ).rejects.toMatchObject({ code: 'media.notFound' });
  });

  it('shows usages in media list', async () => {
    const { directory, file } = workspace();
    const backend = FileBackend.open({ file });
    await run('media add', { source: localPng(directory) }, backend);
    await run(
      'question set-content',
      { ref: 'r1.t1.q1', order: [{ flag: '--image', value: 'photo.png' }] },
      backend,
    );

    const result = (await run('media list', {}, backend)) as {
      data: Array<{ name: string; usedBy: string[] }>;
    };
    const item = result.data.find((candidate) => candidate.name === 'photo.png');
    expect(item?.usedBy).toEqual(['r1.t1.q1']);
  });

  it('renames and removes fixture media by name', async () => {
    const { file } = workspace();
    const backend = FileBackend.open({ file });

    await run('media rename', { name: VIDEO, newName: 'clip.mp4' }, backend);
    expect(backend.pkg.media.Video.map((entry) => entry.name)).toContain('clip.mp4');

    const removed = await run('media remove', { name: 'clip.mp4', force: true }, backend);
    expect(removed.kind).toBe('mutation');
    expect(backend.pkg.media.Video.map((entry) => entry.name)).not.toContain('clip.mp4');
  });
});
