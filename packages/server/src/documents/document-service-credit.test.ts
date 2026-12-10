import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CREDIT_BLOCK_EN,
  CREDIT_BLOCK_RU,
  createEmptyPackage,
  createIdGenerator,
  type Package,
} from '@siqraft/core';
import { afterEach, describe, expect, it } from 'vitest';

import { CreditOptOutStore } from '../settings/credit-optout.js';
import { DocumentService } from './document-service.js';
import { coreCodec } from './codec.js';
import { nodeFsAdapter } from './fs-adapter.js';

/**
 * R-CREDIT-4: the global switch, the first-edit automatic block and the
 * per-package opt-out, exercised over real files.
 */
const roots: string[] = [];

afterEach(async () => {
  while (roots.length > 0) {
    await rm(roots.pop() ?? '', { recursive: true, force: true });
  }
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'siqraft-credit-service-'));
  roots.push(root);
  return root;
}

async function writePackage(
  path: string,
  opts: {
    readonly packageId?: string;
    readonly comments?: string;
    readonly language?: string;
  } = {},
): Promise<Package> {
  const base = createEmptyPackage(createIdGenerator(), 'Imported');
  const pkg: Package = {
    ...base,
    packageId: opts.packageId ?? 'pkg-1',
    language: opts.language ?? '',
    info: { ...base.info, comments: opts.comments ?? '' },
  };
  await writeFile(path, coreCodec.write(pkg));
  return pkg;
}

function commentsOf(bytes: Uint8Array): string {
  return coreCodec.read(bytes).package.info.comments;
}

function serviceFor(
  dataDir: string,
  opts: { readonly credit?: boolean } = {},
): { service: DocumentService; optOut: CreditOptOutStore } {
  const optOut = new CreditOptOutStore({ dataDir });
  const service = new DocumentService({
    fs: nodeFsAdapter,
    dataDir,
    codec: coreCodec,
    credit: { enabled: () => opts.credit ?? true, optOut },
  });
  return { service, optOut };
}

describe('DocumentService R-CREDIT-4', () => {
  it('keeps the file byte-identical until the first edit', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'imported.siq');
    await writePackage(file, { comments: 'Авторский комментарий' });
    const before = await readFile(file);
    const { service } = serviceFor(dir);

    const { handle } = await service.open(file);
    await service.flush();

    expect(handle.doc.entries()).toHaveLength(0);
    expect(handle.doc.pkg.info.comments).toBe('Авторский комментарий');
    expect(await readFile(file)).toEqual(before);
  });

  it('adds the block on the first user edit as its own undo entry', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'imported.siq');
    await writePackage(file);
    const { service } = serviceFor(dir);
    const { handle } = await service.open(file);

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    expect(handle.doc.entries().map((entry) => entry.call.op)).toEqual([
      'package.setCredit',
      'round.add',
    ]);
    expect(handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);

    await service.save(handle.id, { force: true });
    const afterEdit = await readFile(file);
    expect(commentsOf(afterEdit)).toBe(CREDIT_BLOCK_EN);
    expect(coreCodec.read(afterEdit).package.rounds.map((round) => round.name)).toEqual(['R1']);

    // Undo the edit: the block stays because it is a separate journal entry.
    await service.undo(handle.id);
    expect(handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
    await service.save(handle.id, { force: true });
    expect(commentsOf(await readFile(file))).toBe(CREDIT_BLOCK_EN);

    // One more undo removes the block.
    await service.undo(handle.id);
    expect(handle.doc.pkg.info.comments).toBe('');
    await service.save(handle.id, { force: true });
    expect(commentsOf(await readFile(file))).toBe('');
  });

  it('behaves the same for an agent edit (MCP live path)', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'imported.siq');
    await writePackage(file);
    const { service } = serviceFor(dir);
    const { handle } = await service.open(file);

    await service.apply(
      handle.id,
      { op: 'round.add', params: { name: 'Agent' } },
      { author: 'agent:test', group: 'turn-1' },
    );

    expect(handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
    // The agent turn is one group; the block is the separate preceding group.
    await service.undo(handle.id);
    expect(handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
    expect(handle.doc.pkg.rounds).toEqual([]);
  });

  it('adds nothing when the global setting is off', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'imported.siq');
    await writePackage(file);
    const { service } = serviceFor(dir, { credit: false });
    const { handle } = await service.open(file);

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    expect(handle.doc.pkg.info.comments).toBe('');

    // New packages respect the switch too, and still follow the UI language.
    const created = service.newDoc('', 'ru');
    expect(created.doc.pkg.language).toBe('ru');
    expect(created.doc.pkg.info.comments).toBe('');
  });

  it('seeds a new package with the block in the UI language', () => {
    const { service } = serviceFor('/unused');
    const created = service.newDoc('', 'ru');

    expect(created.doc.pkg.language).toBe('ru');
    expect(created.doc.pkg.info.comments).toBe(CREDIT_BLOCK_RU);
  });

  it('remembers an opt-out per package id across reopen and clears it on re-check', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'imported.siq');
    await writePackage(file, { packageId: 'pkg-42', comments: CREDIT_BLOCK_EN });
    const first = serviceFor(dir);
    const { handle } = await first.service.open(file);

    await first.service.apply(
      handle.id,
      { op: 'package.setCredit', params: { enabled: false } },
      { author: 'user', group: 'package:credit' },
    );
    expect(handle.doc.pkg.info.comments).toBe('');
    expect(await first.optOut.has('id:pkg-42')).toBe(true);
    await first.service.save(handle.id, { force: true });

    // Reopen with a fresh service: the opt-out keeps the block away on edit.
    const second = serviceFor(dir);
    const reopened = await second.service.open(file);
    await second.service.apply(
      reopened.handle.id,
      { op: 'round.add', params: { name: 'R1' } },
      { author: 'user' },
    );
    expect(reopened.handle.doc.pkg.info.comments).toBe('');

    // Re-checking adds the block and forgets the opt-out.
    await second.service.apply(
      reopened.handle.id,
      { op: 'package.setCredit', params: { enabled: true } },
      { author: 'user', group: 'package:credit' },
    );
    expect(reopened.handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
    expect(await second.optOut.has('id:pkg-42')).toBe(false);

    // After a save and reopen the auto-add keeps the block in place.
    await second.service.save(reopened.handle.id, { force: true });
    const third = serviceFor(dir);
    const again = await third.service.open(file);
    await third.service.apply(
      again.handle.id,
      { op: 'round.add', params: { name: 'R2' } },
      { author: 'user' },
    );
    expect(again.handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
  });

  it('falls back to the file path when packageId is empty', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'no-id.siq');
    await writePackage(file, { packageId: '', comments: CREDIT_BLOCK_EN });
    const first = serviceFor(dir);
    const { handle } = await first.service.open(file);

    await first.service.apply(
      handle.id,
      { op: 'package.setCredit', params: { enabled: false } },
      { author: 'user' },
    );
    expect(await first.optOut.has(`path:${file}`)).toBe(true);
    await first.service.save(handle.id, { force: true });

    const second = serviceFor(dir);
    const reopened = await second.service.open(file);
    await second.service.apply(
      reopened.handle.id,
      { op: 'round.add', params: { name: 'R1' } },
      { author: 'user' },
    );
    expect(reopened.handle.doc.pkg.info.comments).toBe('');
  });

  it('leaves a hand-edited block alone on the first edit', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'edited.siq');
    const edited = 'Сделано в Siqraft — вариант владельца';
    await writePackage(file, { comments: edited });
    const { service } = serviceFor(dir);
    const { handle } = await service.open(file);

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    expect(handle.doc.pkg.info.comments).toBe(edited);
  });

  it('treats deleting the exact block by hand as an opt-out', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'removed.siq');
    await writePackage(file, { packageId: 'pkg-hand', comments: CREDIT_BLOCK_EN });
    const first = serviceFor(dir);
    const { handle } = await first.service.open(file);

    // The comment field sends `package.setInfo`, not `package.setCredit`.
    await first.service.apply(
      handle.id,
      { op: 'package.setInfo', params: { comments: 'Только мой текст' } },
      { author: 'user' },
    );
    expect(handle.doc.pkg.info.comments).toBe('Только мой текст');
    expect(await first.optOut.has('id:pkg-hand')).toBe(true);
    await first.service.save(handle.id, { force: true });

    // Reopen and edit: the block must not come back on its own.
    const second = serviceFor(dir);
    const reopened = await second.service.open(file);
    await second.service.apply(
      reopened.handle.id,
      { op: 'round.add', params: { name: 'R1' } },
      { author: 'user' },
    );
    expect(reopened.handle.doc.pkg.info.comments).toBe('Только мой текст');
  });

  it('does not treat undoing the automatic block as an opt-out', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'undo-credit.siq');
    await writePackage(file, { packageId: 'pkg-undo' });
    const { service, optOut } = serviceFor(dir);
    const { handle } = await service.open(file);

    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    expect(handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);

    // Undo the edit, then the automatic block itself: no opt-out is stored.
    await service.undo(handle.id);
    expect(handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
    await service.undo(handle.id);
    expect(handle.doc.pkg.info.comments).toBe('');
    expect(await optOut.has('id:pkg-undo')).toBe(false);

    // The next edit adds the block again.
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R2' } }, { author: 'user' });
    expect(handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
  });

  it('does not treat overwriting a not-yet-seen automatic block as an opt-out', async () => {
    const dir = await tempRoot();
    const file = join(dir, 'first-comment.siq');
    await writePackage(file, { packageId: 'pkg-first' });
    const { service, optOut } = serviceFor(dir);
    const { handle } = await service.open(file);

    // First edit: the user types their own comment and never saw the block
    // that the automatic addition puts before this very operation.
    await service.apply(
      handle.id,
      { op: 'package.setInfo', params: { comments: 'Мой комментарий' } },
      { author: 'user' },
    );
    expect(handle.doc.pkg.info.comments).toBe('Мой комментарий');
    expect(await optOut.has('id:pkg-first')).toBe(false);

    // The next edit adds the block again after the user text.
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    expect(handle.doc.pkg.info.comments).toBe(`Мой комментарий\n\n${CREDIT_BLOCK_EN}`);
  });

  it('keeps the creation language and credit choice across recovery', async () => {
    const dir = await tempRoot();
    const { service } = serviceFor(dir);
    const handle = service.newDoc('', 'ru');
    await service.apply(handle.id, { op: 'round.add', params: { name: 'R1' } }, { author: 'user' });
    await service.flushRecovery(handle.id);

    const restarted = new DocumentService({ fs: nodeFsAdapter, dataDir: dir, codec: coreCodec });
    const recovered = await restarted.recover(handle.id);
    expect(recovered.handle.doc.pkg.language).toBe('ru');
    expect(recovered.handle.doc.pkg.info.comments).toBe(CREDIT_BLOCK_RU);

    const offDir = await tempRoot();
    const off = serviceFor(offDir, { credit: false });
    const noCredit = off.service.newDoc('', 'ru');
    await off.service.apply(
      noCredit.id,
      { op: 'round.add', params: { name: 'R1' } },
      { author: 'user' },
    );
    await off.service.flushRecovery(noCredit.id);
    const offRestarted = new DocumentService({
      fs: nodeFsAdapter,
      dataDir: offDir,
      codec: coreCodec,
    });
    const offRecovered = await offRestarted.recover(noCredit.id);
    expect(offRecovered.handle.doc.pkg.info.comments).toBe('');
    expect(offRecovered.handle.doc.pkg.language).toBe('ru');
  });
});
