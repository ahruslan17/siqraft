import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import {
  MEDIA_CATEGORIES,
  createEmptyPackage,
  createIdGenerator,
  type MediaCategory,
  type MediaEntry,
  type Package,
  type RawEntry,
} from '@siqraft/core';
import { describe, expect, it } from 'vitest';

import {
  DocumentError,
  DocumentService,
  nodeFsAdapter,
  type ChangedEvent,
  type FsAdapter,
  type PackageCodec,
} from './index.js';

class MemoryFs implements FsAdapter {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>(['/']);
  fail: ((operation: string, path: string) => boolean) | undefined;

  async readFile(path: string): Promise<Uint8Array> {
    await Promise.resolve();
    this.check('readFile', path);
    const data = this.files.get(path);
    if (data === undefined) {
      throw notFound(path);
    }
    return data.slice();
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    await Promise.resolve();
    this.check('writeFile', path);
    this.files.set(path, data.slice());
  }

  async rename(from: string, to: string): Promise<void> {
    await Promise.resolve();
    this.check('rename', from);
    const data = this.files.get(from);
    if (data === undefined) {
      throw notFound(from);
    }
    this.files.delete(from);
    this.files.set(to, data);
  }

  async fsync(path: string): Promise<void> {
    await Promise.resolve();
    this.check('fsync', path);
  }

  async fsyncDirectory(path: string): Promise<void> {
    await Promise.resolve();
    this.check('fsyncDirectory', path);
  }

  async stat(path: string): Promise<{ size: number; mtimeMs: number } | undefined> {
    await Promise.resolve();
    this.check('stat', path);
    const data = this.files.get(path);
    if (data !== undefined) {
      return { size: data.length, mtimeMs: 0 };
    }
    return this.dirs.has(path) ? { size: 0, mtimeMs: 0 } : undefined;
  }

  async unlink(path: string): Promise<void> {
    await Promise.resolve();
    this.check('unlink', path);
    if (!this.files.delete(path)) {
      throw notFound(path);
    }
  }

  async mkdir(path: string): Promise<void> {
    await Promise.resolve();
    this.check('mkdir', path);
    let current = path;
    for (;;) {
      this.dirs.add(current);
      const parent = dirname(current);
      if (parent === current) {
        break;
      }
      current = parent;
    }
    this.dirs.add('/');
  }

  async readdir(path: string): Promise<string[]> {
    await Promise.resolve();
    this.check('readdir', path);
    if (!this.dirs.has(path)) {
      throw notFound(path);
    }
    return [...this.files.keys()]
      .filter((file) => dirname(file) === path)
      .map((file) => basename(file))
      .sort();
  }

  private check(operation: string, path: string): void {
    if (this.fail?.(operation, path) === true) {
      throw new Error(`Injected failure: ${operation} ${path}`);
    }
  }
}

function notFound(path: string): Error {
  return Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
}

interface WireMedia {
  readonly name: string;
  readonly size: number;
  readonly data: string;
}

interface WireEntry extends Omit<RawEntry, 'compressed'> {
  readonly compressed: string;
}

interface WirePackage extends Omit<Package, 'media' | 'unknownEntries'> {
  readonly media: Record<MediaCategory, readonly WireMedia[]>;
  readonly unknownEntries: readonly WireEntry[];
}

/** Test codec: a JSON round-trip. It is deliberately not a real `.siq` writer. */
function createJsonCodec(): PackageCodec {
  return {
    read(bytes) {
      const raw: unknown = JSON.parse(new TextDecoder().decode(bytes));
      const wire = raw as WirePackage;

      const media = {} as Record<MediaCategory, MediaEntry[]>;
      for (const category of MEDIA_CATEGORIES) {
        media[category] = wire.media[category].map((entry) => {
          const data = new Uint8Array(Buffer.from(entry.data, 'base64'));
          return {
            name: entry.name,
            size: entry.size,
            data: () => data,
          };
        });
      }

      const unknownEntries: RawEntry[] = wire.unknownEntries.map((entry) => ({
        ...entry,
        compressed: new Uint8Array(Buffer.from(entry.compressed, 'base64')),
      }));

      return {
        package: { ...wire, media, unknownEntries },
        warnings: [],
      };
    },

    write(pkg) {
      const media = {} as Record<MediaCategory, WireMedia[]>;
      for (const category of MEDIA_CATEGORIES) {
        media[category] = pkg.media[category].map((entry) => ({
          name: entry.name,
          size: entry.size,
          data: Buffer.from(entry.data()).toString('base64'),
        }));
      }

      const wire: WirePackage = {
        ...pkg,
        media,
        unknownEntries: pkg.unknownEntries.map((entry) => ({
          ...entry,
          compressed: Buffer.from(entry.compressed).toString('base64'),
        })),
      };
      return new TextEncoder().encode(JSON.stringify(wire));
    },
  };
}

function sourceBytes(codec: PackageCodec, name: string): Uint8Array {
  return codec.write(createEmptyPackage(createIdGenerator(), name));
}

function joinPath(...parts: string[]): string {
  return join(...parts);
}

describe('DocumentService', () => {
  it('serializes concurrent apply calls and records journal seq in order', async () => {
    const fs = new MemoryFs();
    const service = new DocumentService({ fs, dataDir: '/data', codec: createJsonCodec() });
    const handle = service.newDoc('Queue');

    const changed: ChangedEvent[] = [];
    service.on('changed', (event) => changed.push(event));

    const names = Array.from({ length: 20 }, (_, index) => `R${index + 1}`);
    await Promise.all(
      names.map((name, index) =>
        service.apply(
          handle.id,
          { op: 'round.add', params: { name } },
          { author: index % 2 === 0 ? 'user' : 'cli' },
        ),
      ),
    );

    expect(handle.doc.entries().map((entry) => entry.seq)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 1),
    );
    expect(handle.doc.pkg.rounds.map((round) => round.name)).toEqual(names);
    expect(changed.map((event) => event.seq)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 1),
    );
    expect(handle.dirty).toBe(true);

    const recoverable = await service.listRecoverable();
    expect(recoverable).toHaveLength(1);
    expect(recoverable[0]?.ops).toBe(20);
  });

  it('undoes and redoes through the service and emits changed events', async () => {
    const fs = new MemoryFs();
    const service = new DocumentService({ fs, dataDir: '/data', codec: createJsonCodec() });
    const handle = service.newDoc('History');
    const changed: ChangedEvent[] = [];
    service.on('changed', (event) => changed.push(event));

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R2' } }, { author: 'user' });

    const undone = await service.undo(handle.id, { author: 'cli' });
    expect(undone?.seq).toBe(3);
    expect(handle.doc.pkg.rounds.map((round) => round.name)).toEqual(['R1']);
    expect(changed[changed.length - 1]).toMatchObject({
      docId: handle.id,
      seq: 3,
      author: 'cli',
    });

    const redone = await service.redo(handle.id, { author: 'agent:test' });
    expect(redone?.seq).toBe(4);
    expect(handle.doc.pkg.rounds.map((round) => round.name)).toEqual(['R1', 'R2']);
    expect(changed[changed.length - 1]).toMatchObject({
      docId: handle.id,
      seq: 4,
      author: 'agent:test',
    });
    expect(handle.dirty).toBe(true);
  });

  it('reverts an earlier journal group through the service', async () => {
    const fs = new MemoryFs();
    const service = new DocumentService({ fs, dataDir: '/data', codec: createJsonCodec() });
    const handle = service.newDoc('Revert');

    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'R1' } },
      { author: 'user', group: 'turn-1' },
    );
    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'R2' } },
      { author: 'user', group: 'turn-2' },
    );

    const reverted = await service.revertGroup(handle.id, 'turn-1', { author: 'cli' });
    expect(handle.doc.pkg.rounds.map((round) => round.name)).toEqual(['R2']);
    expect(reverted.author).toBe('cli');
    expect(reverted.changed.length).toBeGreaterThan(0);
    expect(handle.dirty).toBe(true);
  });

  it.each(['writeFile', 'fsync', 'rename'] as const)(
    'keeps the old file and removes the temp file when %s fails',
    async (failingOperation) => {
      const fs = new MemoryFs();
      const codec = createJsonCodec();
      fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
      const service = new DocumentService({ fs, dataDir: '/data', codec });
      const { handle } = await service.open('/doc.siq');
      await service.apply(
        handle.id,
        { op: 'round.add', params: { name: 'R1' } },
        { author: 'user' },
      );

      const before = fs.files.get('/doc.siq');
      expect(before).toBeDefined();
      fs.fail = (operation, path) =>
        operation === failingOperation && path.includes('.siqraft-tmp-');

      await expect(service.save(handle.id, { force: true })).rejects.toThrow();
      expect(fs.files.get('/doc.siq')).toEqual(before);
      expect(tempFiles(fs)).toEqual([]);
    },
  );

  it('writes a valid new file after a failed save and clears the recovery journal', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });

    fs.fail = (operation, path) => operation === 'rename' && path.includes('.siqraft-tmp-');
    await expect(service.save(handle.id, { force: true })).rejects.toThrow();
    fs.fail = undefined;

    const saved = await service.save(handle.id, { force: true });
    expect(saved.path).toBe('/doc.siq');
    expect(handle.dirty).toBe(false);
    expect(fs.files.get('/doc.siq')?.byteLength).toBeGreaterThan(0);
    expect(tempFiles(fs)).toEqual([]);
    expect(fs.files.has(recoveryFile(fs, handle.id))).toBe(false);
  });

  it('refuses to overwrite a file changed on disk unless forced', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });

    const external = sourceBytes(codec, 'External edit');
    fs.files.set('/doc.siq', external);

    await expect(service.save(handle.id)).rejects.toMatchObject({
      code: 'doc.changedOnDisk',
    });
    expect(handle.changedOnDisk).toBe(true);
    expect(fs.files.get('/doc.siq')).toEqual(external);

    await service.save(handle.id, { force: true });
    expect(handle.changedOnDisk).toBe(false);
    expect(fs.files.get('/doc.siq')).not.toEqual(external);
  });

  it('blocks saving validation errors without force and returns them', async () => {
    const fs = new MemoryFs();
    const service = new DocumentService({ fs, dataDir: '/data', codec: createJsonCodec() });
    const handle = service.newDoc('Empty');

    await expect(service.save(handle.id, { path: '/new.siq' })).rejects.toMatchObject({
      code: 'doc.hasErrors',
    });
    expect(handle.hasErrors).toBe(true);
    expect(fs.files.has('/new.siq')).toBe(false);

    const saved = await service.save(handle.id, { path: '/new.siq', force: true });
    expect(fs.files.has('/new.siq')).toBe(true);
    expect(saved.issues.some((issue) => issue.severity === 'error')).toBe(true);
  });

  it('replays five operations from the recovery journal', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R2' } }, { author: 'user' });
    await service.apply(
      handle.id,
      { op: 'round.rename', params: { round: { path: 'r1' }, name: 'Renamed' } },
      { author: 'cli' },
    );
    await service.apply(
      handle.id,
      { op: 'theme.add', params: { round: { path: 'r1' }, name: 'T1' } },
      { author: 'user' },
    );
    await service.apply(
      handle.id,
      {
        op: 'question.add',
        params: { theme: { path: 'r1.t1' }, price: 100, text: 'Question' },
      },
      { author: 'agent:test' },
    );

    const before = handle.doc.pkg;
    const recoverable = await service.listRecoverable();
    const entry = recoverable[0];
    expect(entry).toBeDefined();
    if (entry === undefined) {
      throw new Error('Recovery entry is missing');
    }

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recovered = await restarted.recover(entry.recoveryPath);

    expect(recovered.replayed).toBe(5);
    expect(recovered.handle.doc.pkg).toEqual(before);
    expect(recovered.handle.dirty).toBe(true);
  });

  it('replays apply, undo, redo and revertGroup recovery entries', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');

    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'R1' } },
      { author: 'user', group: 'g1' },
    );
    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'R2' } },
      { author: 'user', group: 'g2' },
    );
    await service.undo(handle.id, { author: 'user' });
    await service.redo(handle.id, { author: 'cli' });
    await service.revertGroup(handle.id, 'g1', { author: 'user' });

    const before = handle.doc.pkg;
    expect(before.rounds.map((round) => round.name)).toEqual(['R2']);

    const journal = new TextDecoder().decode(await fs.readFile(recoveryFile(fs, handle.id)));
    expect(journal).toContain('"action":"undo"');
    expect(journal).toContain('"action":"redo"');
    expect(journal).toContain('"action":"revertGroup"');

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recovered = await restarted.recover(handle.id);

    expect(recovered.replayed).toBe(5);
    expect(recovered.handle.doc.pkg).toEqual(before);
  });

  it('deletes the recovery journal after save and after close', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });

    const first = await service.open('/doc.siq');
    expect(fs.files.has(recoveryFile(fs, first.handle.id))).toBe(true);
    await service.save(first.handle.id, { force: true });
    expect(fs.files.has(recoveryFile(fs, first.handle.id))).toBe(false);
    await service.close(first.handle.id);

    const second = await service.open('/doc.siq');
    await service.apply(
      second.handle.id,
      { op: 'round.add', params: { name: 'R1' } },
      { author: 'user' },
    );
    expect(fs.files.has(recoveryFile(fs, second.handle.id))).toBe(true);
    await service.close(second.handle.id);
    expect(fs.files.has(recoveryFile(fs, second.handle.id))).toBe(false);
    expect(service.list()).toEqual([]);
  });

  it('writes atomically on a real filesystem', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'siqraft-s02-'));
    try {
      const codec = createJsonCodec();
      const sourcePath = joinPath(directory, 'doc.siq');
      await writeFile(sourcePath, sourceBytes(codec, 'Real'));
      const service = new DocumentService({
        fs: nodeFsAdapter,
        dataDir: joinPath(directory, 'data'),
        codec,
      });

      const { handle } = await service.open(sourcePath);
      await service.apply(
        handle.id,
        { op: 'round.add', params: { name: 'R1' } },
        { author: 'user' },
      );
      const saved = await service.save(handle.id, { force: true });

      expect(saved.path).toBe(sourcePath);
      expect((await readdir(directory)).some((name) => name.includes('.siqraft-tmp-'))).toBe(false);
      expect(await readdir(joinPath(directory, 'data', 'recovery'))).toEqual([]);
      await service.close(handle.id);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('throws a stable error for an unknown document', () => {
    const service = new DocumentService({
      fs: new MemoryFs(),
      dataDir: '/data',
      codec: createJsonCodec(),
    });
    expect(() =>
      service.apply('missing', { op: 'round.add', params: {} }, { author: 'user' }),
    ).toThrow(DocumentError);
  });
});

function tempFiles(fs: MemoryFs): string[] {
  return [...fs.files.keys()].filter((path) => path.includes('.siqraft-tmp-'));
}

function recoveryFile(fs: MemoryFs, docId: string): string {
  return join('/data', 'recovery', `${docId}.jsonl`);
}
