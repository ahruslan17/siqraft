import { describe, expect, it } from 'vitest';

import { createTestPackage } from '../model/test-fixtures.js';
import { Doc } from './doc.js';
import { OpError } from './errors.js';
import { coreRegistry } from './registry.js';
import { createOpContext, createdNodeId } from './test-utils.js';

function createDoc(): Doc {
  return new Doc(createTestPackage(), coreRegistry, createOpContext());
}

function renameRound(doc: Doc, id: string, name: string, group?: string): void {
  doc.apply(
    { op: 'round.rename', params: { round: { id }, name } },
    group === undefined ? { author: 'user' } : { author: 'user', group },
  );
}

function renameTheme(doc: Doc, id: string, name: string, group?: string): void {
  doc.apply(
    { op: 'theme.rename', params: { theme: { id }, name } },
    group === undefined ? { author: 'user' } : { author: 'user', group },
  );
}

describe('Doc journal', () => {
  it('records author, group and changed nodes', () => {
    const doc = createDoc();
    const group = doc.beginGroup('agent:abc', 'turn');
    const result = doc.apply(
      { op: 'theme.rename', params: { theme: { id: 'n3' }, name: 'New' } },
      { author: 'agent:abc', group },
    );
    doc.endGroup(group);

    expect(result.pkg.rounds[0]?.themes[0]?.name).toBe('New');
    const entries = doc.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      seq: 1,
      author: 'agent:abc',
      group,
      label: 'turn',
      changed: [{ id: 'n3' }],
    });
    expect(doc.seq).toBe(1);
  });

  it('gives every call without a group a fresh group', () => {
    const doc = createDoc();
    renameRound(doc, 'n2', 'One');
    renameTheme(doc, 'n3', 'Two');
    const [first, second] = doc.entries();

    expect(first?.group).not.toBe(second?.group);
  });

  it('undoes a whole group and redoes it', () => {
    const initial = createTestPackage();
    const doc = new Doc(initial, coreRegistry, createOpContext());
    const group = doc.beginGroup('user', 'edit');
    renameRound(doc, 'n2', 'Round renamed', group);
    renameTheme(doc, 'n3', 'Theme renamed', group);
    doc.endGroup(group);

    const undone = doc.undo();
    expect(undone).toHaveLength(2);
    expect(undone?.every((entry) => entry.group === group)).toBe(true);
    expect(doc.pkg).toEqual(initial);
    expect(doc.entries()).toHaveLength(0);

    const redone = doc.redo();
    expect(redone).toHaveLength(2);
    expect(doc.pkg.rounds[0]?.name).toBe('Round renamed');
    expect(doc.pkg.rounds[0]?.themes[0]?.name).toBe('Theme renamed');
  });

  it('undo and redo walk groups in order', () => {
    const initial = createTestPackage();
    const doc = new Doc(initial, coreRegistry, createOpContext());
    renameRound(doc, 'n2', 'First');
    renameTheme(doc, 'n3', 'Second');

    expect(doc.undo()).toHaveLength(1);
    expect(doc.pkg.rounds[0]?.themes[0]?.name).toBe('Theme A');
    expect(doc.undo()).toHaveLength(1);
    expect(doc.pkg).toEqual(initial);

    expect(doc.redo()).toHaveLength(1);
    expect(doc.pkg.rounds[0]?.name).toBe('First');
    expect(doc.redo()).toHaveLength(1);
    expect(doc.pkg.rounds[0]?.themes[0]?.name).toBe('Second');
  });

  it('keeps redo empty when a new op follows undo', () => {
    const doc = createDoc();
    renameRound(doc, 'n2', 'First');
    doc.undo();
    renameTheme(doc, 'n3', 'Second');

    expect(doc.redo()).toBeUndefined();
    expect(doc.pkg.rounds[0]?.themes[0]?.name).toBe('Second');
  });

  it('redo restores the same node ids after a removal', () => {
    const doc = createDoc();
    const result = doc.apply({ op: 'round.add', params: { name: 'Stable' } }, { author: 'user' });
    const createdId = createdNodeId(result);
    doc.undo();
    doc.redo();

    expect(doc.pkg.rounds.at(-1)?.id).toBe(createdId);
    expect(doc.pkg.rounds.at(-1)?.name).toBe('Stable');
  });

  it('returns undefined when there is nothing to undo or redo', () => {
    const doc = createDoc();
    expect(doc.undo()).toBeUndefined();
    expect(doc.redo()).toBeUndefined();
  });

  it('keeps sequence numbers monotonic across undo and redo', () => {
    const doc = createDoc();
    renameRound(doc, 'n2', 'First');
    expect(doc.seq).toBe(1);
    doc.undo();
    expect(doc.seq).toBe(2);
    doc.redo();
    expect(doc.seq).toBe(3);
    renameRound(doc, 'n2', 'Third');
    expect(doc.seq).toBe(4);
  });
});

describe('Doc revertGroup', () => {
  it('reverts an old group and records a new group', () => {
    const doc = createDoc();
    const group = doc.beginGroup('agent:turn', 'add round');
    const added = doc.apply(
      { op: 'round.add', params: { name: 'Agent round' } },
      { author: 'agent:turn', group },
    );
    doc.endGroup(group);
    const addedId = createdNodeId(added);

    renameRound(doc, 'n2', 'User rename');
    expect(doc.pkg.rounds.map((round) => round.id)).toContain(addedId);

    doc.revertGroup(group, { author: 'user' });

    expect(doc.pkg.rounds.map((round) => round.id)).not.toContain(addedId);
    expect(doc.pkg.rounds[0]?.name).toBe('User rename');
    const entries = doc.entries();
    expect(entries).toHaveLength(3);
    const revertEntries = entries.filter((entry) => entry.group !== group);
    expect(revertEntries.at(-1)?.author).toBe('user');
    expect(revertEntries.at(-1)?.group).not.toBe(group);
  });

  it('fails with undo.conflict when a node was removed by a later group', () => {
    const doc = createDoc();
    const group = doc.beginGroup('agent:turn', 'add round');
    const added = doc.apply(
      { op: 'round.add', params: { name: 'Agent round' } },
      { author: 'agent:turn', group },
    );
    doc.endGroup(group);
    const addedId = createdNodeId(added);
    doc.apply({ op: 'round.remove', params: { round: { id: addedId } } }, { author: 'user' });

    const before = doc.pkg;
    const entriesBefore = doc.entries();

    let error: unknown;
    try {
      doc.revertGroup(group);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(OpError);
    expect((error as OpError).code).toBe('undo.conflict');
    expect(doc.pkg).toBe(before);
    expect(doc.entries()).toEqual(entriesBefore);
  });

  it('rejects unknown groups', () => {
    const doc = createDoc();
    expect(() => doc.revertGroup('missing')).toThrowError(OpError);
  });
});

describe('Doc atomicity and notifications', () => {
  it('does not change model or journal when a batch fails', () => {
    const initial = createTestPackage();
    const doc = new Doc(initial, coreRegistry, createOpContext());

    expect(() =>
      doc.apply(
        {
          op: 'batch',
          params: {
            ops: [
              { op: 'round.rename', params: { round: { id: 'n2' }, name: 'x' } },
              { op: 'round.remove', params: { round: { id: 'n999' } } },
            ],
          },
        },
        { author: 'user' },
      ),
    ).toThrowError(OpError);

    expect(doc.pkg).toBe(initial);
    expect(doc.entries()).toHaveLength(0);
    expect(doc.seq).toBe(0);
  });

  it('notifies subscribers on apply, undo and redo', () => {
    const doc = createDoc();
    const events: Array<{ seq: number; changed: unknown }> = [];
    const unsubscribe = doc.subscribe((event) => events.push(event));

    doc.apply(
      { op: 'round.rename', params: { round: { id: 'n2' }, name: 'x' } },
      { author: 'user' },
    );
    doc.undo();
    doc.redo();
    unsubscribe();
    doc.apply(
      { op: 'round.rename', params: { round: { id: 'n2' }, name: 'y' } },
      { author: 'user' },
    );

    expect(events).toHaveLength(3);
    expect(events[0]?.changed).toEqual([{ id: 'n2' }]);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3]);
  });
});
