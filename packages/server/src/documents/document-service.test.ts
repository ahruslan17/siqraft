import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import {
  CREDIT_BLOCK_EN,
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
  type AutosaveEvent,
  type ChangedEvent,
  type FsAdapter,
  type PackageCodec,
  type SavedEvent,
} from './index.js';

class MemoryFs implements FsAdapter {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>(['/']);
  /** Rename targets in call order; used to count journal rewrites. */
  readonly renameTargets: string[] = [];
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
    this.renameTargets.push(to);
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
    // X20b: the journal belongs to an open document, so the banner must not
    // offer it; the operations are still on disk.
    expect(recoverable).toEqual([]);
    expect(journalOf(fs, handle.id).operations).toHaveLength(20);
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

  it('writes a valid new file after a failed save and resets the recovery journal', async () => {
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
    const journal = journalOf(fs, handle.id);
    expect(journal.operations).toEqual([]);
    expect(journal.header).toMatchObject({ source: 'file', path: '/doc.siq' });
    expect(journal.header.hash).toBe(sha256(fs.files.get('/doc.siq')));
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
    await service.flushRecovery(handle.id);
    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recoverable = await restarted.listRecoverable();
    const entry = recoverable[0];
    expect(entry).toBeDefined();
    if (entry === undefined) {
      throw new Error('Recovery entry is missing');
    }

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

    await service.flushRecovery(handle.id);
    const journal = new TextDecoder().decode(await fs.readFile(recoveryFile(fs, handle.id)));
    expect(journal).toContain('"action":"undo"');
    expect(journal).toContain('"action":"redo"');
    expect(journal).toContain('"action":"revertGroup"');

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recovered = await restarted.recover(handle.id);

    expect(recovered.replayed).toBe(5);
    expect(recovered.handle.doc.pkg).toEqual(before);
  });

  it('keeps a header-only journal after save and deletes it after close', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });

    const first = await service.open('/doc.siq');
    expect(fs.files.has(recoveryFile(fs, first.handle.id))).toBe(true);
    await service.save(first.handle.id, { force: true });
    // The journal now restarts from the saved file: fresh hash, no operations.
    expect(fs.files.has(recoveryFile(fs, first.handle.id))).toBe(true);
    expect(journalOf(fs, first.handle.id).operations).toEqual([]);
    await service.close(first.handle.id);
    expect(fs.files.has(recoveryFile(fs, first.handle.id))).toBe(false);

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
      const recoveryFiles = await readdir(joinPath(directory, 'data', 'recovery'));
      expect(recoveryFiles).toEqual([`${handle.id}.jsonl`]);
      await service.close(handle.id);
      expect(await readdir(joinPath(directory, 'data', 'recovery'))).toEqual([]);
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

  it('recovers edits made after a save instead of rejecting the old journal hash', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });

    const { handle } = await service.open('/doc.siq');
    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'Saved' } },
      { author: 'user' },
    );
    await service.save(handle.id, { force: true });

    const journalAfterSave = journalOf(fs, handle.id);
    expect(journalAfterSave.header).toMatchObject({ source: 'file', path: '/doc.siq' });
    expect(journalAfterSave.header.hash).toBe(sha256(fs.files.get('/doc.siq')));
    expect(journalAfterSave.operations).toEqual([]);

    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'After save' } },
      { author: 'cli' },
    );
    await waitForJournal(fs, handle.id, 1);
    expect(journalOf(fs, handle.id).operations).toHaveLength(1);
    expect(journalOf(fs, handle.id).header.hash).toBe(sha256(fs.files.get('/doc.siq')));

    // Crash: a fresh service sees the journal and replays it over the file.
    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recoverable = await restarted.listRecoverable();
    expect(recoverable).toHaveLength(1);
    expect(recoverable[0]).toMatchObject({ path: '/doc.siq', name: 'doc.siq', ops: 1 });

    const recovered = await restarted.recover(handle.id);
    expect(recovered.replayed).toBe(1);
    expect(recovered.handle.doc.pkg.rounds.map((round) => round.name)).toEqual([
      'Saved',
      'After save',
    ]);
    expect(recovered.handle.dirty).toBe(true);
  });

  it('keeps only the edits after the last save for a file saved twice', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await service.save(handle.id, { force: true });
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R2' } }, { author: 'user' });
    await service.save(handle.id, { force: true });
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R3' } }, { author: 'user' });
    await waitForJournal(fs, handle.id, 1);

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recoverable = await restarted.listRecoverable();
    expect(recoverable[0]?.ops).toBe(1);

    const recovered = await restarted.recover(handle.id);
    expect(recovered.replayed).toBe(1);
    expect(recovered.handle.doc.pkg.rounds.map((round) => round.name)).toEqual(['R1', 'R2', 'R3']);
  });

  it('follows the new path after Save As', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    const original = sourceBytes(codec, 'Source');
    fs.files.set('/doc.siq', original);
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await service.save(handle.id, { path: '/copy.siq', force: true });
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R2' } }, { author: 'user' });
    expect(fs.files.get('/doc.siq')).toEqual(original);
    await waitForJournal(fs, handle.id, 1);

    const journal = journalOf(fs, handle.id);
    expect(journal.header).toMatchObject({ source: 'file', path: '/copy.siq', name: 'copy.siq' });
    expect(journal.header.hash).toBe(sha256(fs.files.get('/copy.siq')));

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recoverable = await restarted.listRecoverable();
    expect(recoverable[0]).toMatchObject({ path: '/copy.siq', name: 'copy.siq', ops: 1 });

    const recovered = await restarted.recover(handle.id);
    expect(recovered.handle.path).toBe('/copy.siq');
    expect(recovered.handle.doc.pkg.rounds.map((round) => round.name)).toEqual(['R1', 'R2']);
  });

  it('recovers a document created with newDoc that has no path', async () => {
    const fs = new MemoryFs();
    const service = new DocumentService({ fs, dataDir: '/data', codec: createJsonCodec() });
    const handle = service.newDoc('Untitled');
    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'Draft' } },
      { author: 'user' },
    );
    await service.apply(
      handle.id,
      { op: 'theme.add', params: { round: { path: 'r1' }, name: 'Theme' } },
      { author: 'agent:test' },
    );
    await waitForJournal(fs, handle.id, 2);

    const restarted = new DocumentService({ fs, dataDir: '/data', codec: createJsonCodec() });
    const recoverable = await restarted.listRecoverable();
    expect(recoverable).toHaveLength(1);
    expect(recoverable[0]).toMatchObject({ path: undefined, name: 'Untitled', ops: 2 });

    const recovered = await restarted.recover(handle.id);
    expect(recovered.replayed).toBe(2);
    expect(recovered.handle.path).toBeUndefined();
    expect(recovered.handle.doc.pkg.rounds.map((round) => round.name)).toEqual(['Draft']);
    expect(recovered.handle.doc.pkg.rounds[0]?.themes.map((theme) => theme.name)).toEqual([
      'Theme',
    ]);
    expect(recovered.handle.dirty).toBe(true);
  });

  it('starts a new document with the credit block', () => {
    const fs = new MemoryFs();
    const service = new DocumentService({ fs, dataDir: '/data', codec: createJsonCodec() });

    const handle = service.newDoc('Credit');

    expect(handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
  });

  it('keeps the credit block when a new document is recovered', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const handle = service.newDoc('Credit');
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await waitForJournal(fs, handle.id, 1);

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recovered = await restarted.recover(handle.id);

    expect(recovered.handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
  });

  it('removes the credit block when the recovery journal disables it', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const handle = service.newDoc('No credit');
    await service.apply(
      handle.id,
      { op: 'package.setCredit', params: { enabled: false } },
      { author: 'user' },
    );
    expect(handle.doc.pkg.info.comments).toBe('');
    await waitForJournal(fs, handle.id, 1);

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recovered = await restarted.recover(handle.id);

    expect(recovered.handle.doc.pkg.info.comments).toBe('');
  });

  it('does not add the credit block or write the file when a package is opened', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    const base = createEmptyPackage(createIdGenerator(), 'Imported');
    const bytes = codec.write({
      ...base,
      info: { ...base.info, comments: 'Авторский комментарий' },
    });
    fs.files.set('/imported.siq', bytes);
    const service = new DocumentService({
      fs,
      dataDir: '/data',
      codec,
      autosave: { enabled: () => true, debounceMs: 5, maxDelayMs: 20 },
    });
    const saved: SavedEvent[] = [];
    service.on('saved', (event) => saved.push(event));

    const { handle } = await service.open('/imported.siq');
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(handle.doc.pkg.info.comments).toBe('Авторский комментарий');
    expect(saved).toEqual([]);
    expect(fs.files.get('/imported.siq')).toEqual(bytes);
  });

  it('recovers a bytes document from its sidecar until it is saved', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const bytes = sourceBytes(codec, 'From bytes');
    const { handle } = await service.openBytes(bytes, 'drop.siq');
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });

    const basePath = join('/data', 'recovery', `${handle.id}.base.siq`);
    expect(fs.files.get(basePath)).toEqual(bytes);
    await waitForJournal(fs, handle.id, 1);

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recoverable = await restarted.listRecoverable();
    expect(recoverable).toHaveLength(1);
    expect(recoverable[0]).toMatchObject({ path: undefined, name: 'drop.siq', ops: 1 });

    const recovered = await restarted.recover(handle.id);
    expect(recovered.replayed).toBe(1);
    expect(recovered.handle.doc.pkg.rounds.map((round) => round.name)).toEqual(['R1']);
    expect(recovered.handle.path).toBeUndefined();
    expect(recovered.handle.dirty).toBe(true);
    expect(fs.files.has(basePath)).toBe(true);

    const saved = await restarted.save(handle.id, { path: '/saved.siq', force: true });
    expect(saved.path).toBe('/saved.siq');
    expect(fs.files.has(basePath)).toBe(false);
    expect(journalOf(fs, handle.id).header).toMatchObject({
      source: 'file',
      path: '/saved.siq',
    });
  });

  it('rejects a bytes journal whose sidecar is missing', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set(
      join('/data', 'recovery', 'broken.jsonl'),
      new TextEncoder().encode(
        `${JSON.stringify({
          path: null,
          hash: sha256(sourceBytes(codec, 'Gone')),
          name: 'gone.siq',
          source: 'bytes',
        })}\n`,
      ),
    );

    const service = new DocumentService({ fs, dataDir: '/data', codec });
    await expect(service.recover('broken')).rejects.toMatchObject({ code: 'recovery.invalid' });
  });

  it('ignores a torn last journal line and replays the intact operations', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await service.flushRecovery(handle.id);

    const journalPath = recoveryFile(fs, handle.id);
    const intact = new TextDecoder().decode(await fs.readFile(journalPath));
    fs.files.set(journalPath, new TextEncoder().encode(`${intact}{"seq":2,"call":`));

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recovered = await restarted.recover(handle.id);
    expect(recovered.replayed).toBe(1);
    expect(recovered.handle.doc.pkg.rounds.map((round) => round.name)).toEqual(['R1']);
  });

  it('coalesces concurrent journal writes and keeps the last operation on disk', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');
    fs.renameTargets.length = 0;

    const startedAt = Date.now();
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        service.apply(
          handle.id,
          { op: 'round.add', params: { name: `R${index + 1}` } },
          { author: 'agent:test' },
        ),
      ),
    );

    // No explicit flush: the journal must reach the disk by itself.
    const deadline = startedAt + 1000;
    while (journalOf(fs, handle.id).operations.length < 20) {
      expect(Date.now()).toBeLessThan(deadline);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(Date.now()).toBeLessThan(deadline);

    const journalWrites = fs.renameTargets.filter((path) => path.endsWith('.jsonl')).length;
    expect(journalWrites).toBeGreaterThan(0);
    expect(journalWrites).toBeLessThanOrEqual(4);
    expect(tempFiles(fs)).toEqual([]);
  });

  it('keeps the previous journal when an atomic journal write fails', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await service.flushRecovery(handle.id);

    const before = new TextDecoder().decode(await fs.readFile(recoveryFile(fs, handle.id)));
    fs.fail = (operation, path) => operation === 'rename' && path.includes('.jsonl.siqraft-tmp-');

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R2' } }, { author: 'user' });
    await expect(service.flushRecovery(handle.id)).rejects.toThrow();
    expect(new TextDecoder().decode(await fs.readFile(recoveryFile(fs, handle.id)))).toBe(before);
    expect(tempFiles(fs)).toEqual([]);

    fs.fail = undefined;
    await service.flushRecovery(handle.id);
    expect(journalOf(fs, handle.id).operations).toHaveLength(2);
  });

  it('hides and prunes header-only journals left by save or by opening', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');
    expect(journalOf(fs, handle.id).operations).toEqual([]);

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    expect(await restarted.listRecoverable()).toEqual([]);

    await restarted.pruneEmptyRecoveries();
    expect(fs.files.has(recoveryFile(fs, handle.id))).toBe(false);
  });

  it('reports a journal modified time and discards a journal with its sidecar', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const bytes = sourceBytes(codec, 'From bytes');
    const { handle } = await service.openBytes(bytes, 'drop.siq');
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await waitForJournal(fs, handle.id, 1);

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    const recoverable = await restarted.listRecoverable();
    expect(recoverable).toHaveLength(1);
    expect(Number.isNaN(new Date(recoverable[0]?.updatedAt ?? '').getTime())).toBe(false);

    const basePath = join('/data', 'recovery', `${handle.id}.base.siq`);
    expect(fs.files.has(basePath)).toBe(true);
    await restarted.discardRecovery(handle.id);
    expect(fs.files.has(recoveryFile(fs, handle.id))).toBe(false);
    expect(fs.files.has(basePath)).toBe(false);
    expect(await restarted.listRecoverable()).toEqual([]);
  });

  it('refuses a journal whose file changed and replays it over the current bytes on request', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({ fs, dataDir: '/data', codec });
    const { handle } = await service.open('/doc.siq');
    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'Unsaved' } },
      { author: 'user' },
    );
    await waitForJournal(fs, handle.id, 1);

    // External edit: the file bytes no longer match the journal header hash.
    fs.files.set('/doc.siq', sourceBytes(codec, 'Changed outside'));

    const restarted = new DocumentService({ fs, dataDir: '/data', codec });
    await expect(restarted.recover(handle.id)).rejects.toMatchObject({
      code: 'recovery.sourceChanged',
    });

    const recovered = await restarted.recover(handle.id, { overwrite: true });
    expect(recovered.replayed).toBe(1);
    expect(recovered.handle.doc.pkg.rounds.map((round) => round.name)).toEqual(['Unsaved']);
    expect(recovered.handle.dirty).toBe(true);
    // The rewritten journal must point at the current file, so a second crash
    // does not report the source as changed again.
    expect(journalOf(fs, handle.id).header.hash).toBe(sha256(fs.files.get('/doc.siq')));

    const third = new DocumentService({ fs, dataDir: '/data', codec });
    const again = await third.recover(handle.id);
    expect(again.replayed).toBe(1);
  });

  it('coalesces a stream of fifty agent operations into one autosave', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({
      fs,
      dataDir: '/data',
      codec,
      autosave: { enabled: () => true, debounceMs: 25, maxDelayMs: 120 },
    });
    const { handle } = await service.open('/doc.siq');
    const savedEvents: SavedEvent[] = [];
    const autosaveEvents: AutosaveEvent[] = [];
    service.on('saved', (event) => savedEvents.push(event));
    service.on('autosave', (event) => autosaveEvents.push(event));
    fs.renameTargets.length = 0;

    await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        service.apply(
          handle.id,
          { op: 'round.add', params: { name: `R${index + 1}` } },
          { author: 'agent:test' },
        ),
      ),
    );

    await eventually(() => !handle.dirty);
    const writes = fs.renameTargets.filter((path) => path === '/doc.siq');
    expect(writes.length).toBeGreaterThanOrEqual(1);
    expect(writes.length).toBeLessThanOrEqual(2);

    // The last operation is on disk, and it went through the shared codec.
    const written = codec.read(fs.files.get('/doc.siq') ?? new Uint8Array()).package;
    expect(written.rounds).toHaveLength(50);
    expect(written.rounds.at(-1)?.name).toBe('R50');
    expect(savedEvents.at(-1)).toMatchObject({ path: '/doc.siq', auto: true });
    expect(autosaveEvents.some((event) => event.status === 'saved')).toBe(true);
    // The journal is reset exactly like after a manual save (X20).
    expect(journalOf(fs, handle.id).operations).toEqual([]);
  });

  it('autosaves a package with validator errors so progress is not lost', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    const service = new DocumentService({
      fs,
      dataDir: '/data',
      codec,
      autosave: { enabled: () => true, debounceMs: 10, maxDelayMs: 40 },
    });
    const handle = service.newDoc('Empty');
    // An empty package fails validation; `force` gives the document a path.
    await service.save(handle.id, { path: '/new.siq', force: true });
    const before = fs.files.get('/new.siq');

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await eventually(() => !handle.dirty);

    expect(handle.hasErrors).toBe(true);
    expect(fs.files.get('/new.siq')).not.toEqual(before);
  });

  it('retries a failed autosave with backoff and keeps the latest edit', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({
      fs,
      dataDir: '/data',
      codec,
      autosave: {
        enabled: () => true,
        debounceMs: 5,
        maxDelayMs: 20,
        retryBaseMs: 10,
        retryMaxMs: 40,
      },
    });
    const { handle } = await service.open('/doc.siq');
    const statuses: string[] = [];
    service.on('autosave', (event) => statuses.push(event.status));

    let failures = 1;
    fs.fail = (operation, path) => {
      if (operation !== 'rename' || !path.includes('.siq.siqraft-tmp-') || failures === 0) {
        return false;
      }
      failures -= 1;
      return true;
    };

    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'Retried' } },
      { author: 'user' },
    );
    await eventually(() => !handle.dirty, 3000);

    expect(statuses).toContain('error');
    expect(statuses.at(-1)).toBe('saved');
    const written = codec.read(fs.files.get('/doc.siq') ?? new Uint8Array()).package;
    expect(written.rounds.map((round) => round.name)).toEqual(['Retried']);
  });

  it('pauses autosave when the file changed on disk', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({
      fs,
      dataDir: '/data',
      codec,
      autosave: { enabled: () => true, debounceMs: 10, maxDelayMs: 30 },
    });
    const { handle } = await service.open('/doc.siq');
    const statuses: string[] = [];
    service.on('autosave', (event) => statuses.push(event.status));

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await eventually(() => !handle.dirty);

    const external = sourceBytes(codec, 'External edit');
    fs.files.set('/doc.siq', external);
    fs.renameTargets.length = 0;

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R2' } }, { author: 'user' });
    await eventually(() => handle.changedOnDisk);

    expect(statuses).toContain('paused');
    expect(handle.dirty).toBe(true);
    expect(fs.files.get('/doc.siq')).toEqual(external);
    expect(fs.renameTargets.filter((path) => path === '/doc.siq')).toEqual([]);
  });

  it('does not write when the autosave setting is off', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({
      fs,
      dataDir: '/data',
      codec,
      recoveryFlushIntervalMs: 10,
      autosave: { enabled: () => false, debounceMs: 5, maxDelayMs: 10 },
    });
    const { handle } = await service.open('/doc.siq');
    const before = fs.files.get('/doc.siq');
    fs.renameTargets.length = 0;

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await eventually(() => journalOf(fs, handle.id).operations.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(handle.dirty).toBe(true);
    expect(fs.files.get('/doc.siq')).toEqual(before);
    expect(fs.renameTargets.filter((path) => path === '/doc.siq')).toEqual([]);
    expect(journalOf(fs, handle.id).operations).toHaveLength(1);
    // Shutdown reports the unsaved document, so the desktop keeps its prompt.
    expect((await service.flush()).dirty).toBe(true);
  });

  it('flushes a pending autosave on close', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/doc.siq', sourceBytes(codec, 'Source'));
    const service = new DocumentService({
      fs,
      dataDir: '/data',
      codec,
      // Longer than the test: only `close` may write.
      autosave: { enabled: () => true, debounceMs: 60_000, maxDelayMs: 60_000 },
    });
    const { handle } = await service.open('/doc.siq');
    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'Before close' } },
      { author: 'user' },
    );
    expect(fs.files.has(recoveryFile(fs, handle.id))).toBe(true);

    await service.close(handle.id);

    const written = codec.read(fs.files.get('/doc.siq') ?? new Uint8Array()).package;
    expect(written.rounds.map((round) => round.name)).toEqual(['Before close']);
    expect(fs.files.has(recoveryFile(fs, handle.id))).toBe(false);
  });

  it('flushes pending autosaves of every open document on shutdown', async () => {
    const fs = new MemoryFs();
    const codec = createJsonCodec();
    fs.files.set('/one.siq', sourceBytes(codec, 'One'));
    fs.files.set('/two.siq', sourceBytes(codec, 'Two'));
    const service = new DocumentService({
      fs,
      dataDir: '/data',
      codec,
      autosave: { enabled: () => true, debounceMs: 60_000, maxDelayMs: 60_000 },
    });
    const first = (await service.open('/one.siq')).handle;
    const second = (await service.open('/two.siq')).handle;
    await service.apply(
      first.id,
      { op: 'round.add', params: { name: 'First' } },
      { author: 'user' },
    );
    await service.apply(
      second.id,
      { op: 'round.add', params: { name: 'Second' } },
      {
        author: 'user',
      },
    );

    const flushed = await service.flush();
    expect(flushed.dirty).toBe(false);

    const one = codec.read(fs.files.get('/one.siq') ?? new Uint8Array()).package;
    const two = codec.read(fs.files.get('/two.siq') ?? new Uint8Array()).package;
    expect(one.rounds.map((round) => round.name)).toEqual(['First']);
    expect(two.rounds.map((round) => round.name)).toEqual(['Second']);
    expect(first.dirty).toBe(false);
    expect(second.dirty).toBe(false);
  });
  it('keeps a pathless document in the journal instead of writing a file', async () => {
    const fs = new MemoryFs();
    const service = new DocumentService({
      fs,
      dataDir: '/data',
      codec: createJsonCodec(),
      recoveryFlushIntervalMs: 10,
      autosave: { enabled: () => true, debounceMs: 5, maxDelayMs: 10 },
    });
    const handle = service.newDoc('Draft');
    fs.renameTargets.length = 0;

    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'Draft round' } },
      {
        author: 'user',
      },
    );
    await eventually(() => journalOf(fs, handle.id).operations.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(handle.dirty).toBe(true);
    expect(handle.path).toBeUndefined();
    expect(fs.renameTargets.filter((path) => path.endsWith('.siq'))).toEqual([]);
    expect(journalOf(fs, handle.id).operations).toHaveLength(1);
  });
});

function tempFiles(fs: MemoryFs): string[] {
  return [...fs.files.keys()].filter((path) => path.includes('.siqraft-tmp-'));
}

/** Polls a synchronous predicate; autosave runs on real timers. */
async function eventually(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) {
      throw new Error('Condition was not met in time');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function recoveryFile(fs: MemoryFs, docId: string): string {
  return join('/data', 'recovery', `${docId}.jsonl`);
}

function sha256(bytes: Uint8Array | undefined): string {
  if (bytes === undefined) {
    throw new Error('Missing bytes');
  }
  return createHash('sha256').update(bytes).digest('hex');
}

interface ParsedJournal {
  readonly header: Record<string, unknown>;
  readonly operations: unknown[];
}

function journalOf(fs: MemoryFs, docId: string): ParsedJournal {
  const data = fs.files.get(recoveryFile(fs, docId));
  if (data === undefined) {
    return { header: {}, operations: [] };
  }
  const lines = new TextDecoder()
    .decode(data)
    .split('\n')
    .filter((line) => line.trim() !== '');
  const header = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
  const operations = lines.slice(1).map((line) => JSON.parse(line) as unknown);
  return { header, operations };
}

/**
 * Waits for the detached journal writer, mirroring the product guarantee that
 * the last operation reaches the disk within one second of being accepted.
 */
async function waitForJournal(fs: MemoryFs, docId: string, ops: number): Promise<void> {
  const deadline = Date.now() + 1000;
  while (journalOf(fs, docId).operations.length < ops) {
    if (Date.now() >= deadline) {
      throw new Error(`Journal for ${docId} did not reach ${ops} operations in 1s`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
