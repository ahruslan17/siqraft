import { describe, expect, it } from 'vitest';

import { createTestPackage } from '../model/test-fixtures.js';
import type { Package } from '../model/types.js';
import { OpError } from './errors.js';
import { coreRegistry } from './registry.js';
import { applyOp, createOpContext, deepFreeze } from './test-utils.js';
import type { OpResult } from './types.js';

function expectOpError(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(OpError);
    expect((error as OpError).code).toBe(code);
    return;
  }
  throw new Error(`Expected OpError ${code}`);
}

function expectInverse(pkg: Package, result: OpResult): void {
  const back = applyOp(result.pkg, result.inverse.op, result.inverse.params);
  expect(back.pkg).toEqual(pkg);
}

describe('round ops', () => {
  it('round.add appends with defaults and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'round.add', { name: 'New round' }, createOpContext());
    const created = result.pkg.rounds.at(-1);

    expect(result.created).toEqual({ id: created?.id });
    expect(created).toMatchObject({
      name: 'New round',
      type: 'standart',
      info: { authors: [], sources: [], comments: '', showmanComments: '' },
      themes: [],
    });
    expect(result.changed).toEqual([{ id: created?.id }]);
    expectInverse(pkg, result);
  });

  it('round.add honours index and explicit type', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'round.add', { index: 0, name: 'First', type: 'final' });
    expect(result.pkg.rounds[0]).toMatchObject({ name: 'First', type: 'final' });
    expect(result.pkg.rounds).toHaveLength(3);
    expectInverse(pkg, result);
  });

  it('round.add rejects an out-of-range index', () => {
    const pkg = createTestPackage();
    expectOpError(() => applyOp(pkg, 'round.add', { index: 3, name: 'x' }), 'index.outOfRange');
    expectOpError(() => applyOp(pkg, 'round.add', { index: -1, name: 'x' }), 'op.invalidParams');
  });

  it('round.remove removes the whole subtree and reverses with original ids', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'round.remove', { round: { id: 'n2' } });
    expect(result.pkg.rounds.map((round) => round.id)).toEqual(['n8']);
    expect(result.inverse).toMatchObject({
      op: '_round.insert',
      params: { index: 0, round: { id: 'n2' } },
    });
    expectInverse(pkg, result);
  });

  it('round.remove reports missing and wrong-kind nodes', () => {
    const pkg = createTestPackage();
    expectOpError(() => applyOp(pkg, 'round.remove', { round: { id: 'n999' } }), 'node.notFound');
    expectOpError(() => applyOp(pkg, 'round.remove', { round: { path: 'r9' } }), 'node.notFound');
    expectOpError(() => applyOp(pkg, 'round.remove', { round: { id: 'n3' } }), 'node.wrongKind');
  });

  it('round.move moves and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'round.move', { round: { path: 'r1' }, toIndex: 1 });
    expect(result.pkg.rounds.map((round) => round.id)).toEqual(['n8', 'n2']);
    expect(result.inverse).toEqual({
      op: 'round.move',
      params: { round: { id: 'n2' }, toIndex: 0 },
    });
    expectInverse(pkg, result);
  });

  it('round.move rejects an out-of-range target', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'round.move', { round: { id: 'n2' }, toIndex: 2 }),
      'index.outOfRange',
    );
  });

  it('round.rename and round.setType reverse', () => {
    const pkg = createTestPackage();
    const renamed = applyOp(pkg, 'round.rename', { round: { id: 'n2' }, name: 'Renamed' });
    expect(renamed.pkg.rounds[0]?.name).toBe('Renamed');
    expectInverse(pkg, renamed);

    const typed = applyOp(pkg, 'round.setType', { round: { id: 'n2' }, type: 'final' });
    expect(typed.pkg.rounds[0]?.type).toBe('final');
    expectInverse(pkg, typed);
  });

  it('round.setType rejects unknown types', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'round.setType', { round: { id: 'n2' }, type: 'unknown' }),
      'op.invalidParams',
    );
  });

  it('round.setType restores a non-standard type loaded from disk', () => {
    const pkg = createTestPackage();
    const first = pkg.rounds[0];
    if (first === undefined) {
      throw new Error('Fixture must have a round');
    }
    const custom: Package = {
      ...pkg,
      rounds: [{ ...first, type: 'custom' }, ...pkg.rounds.slice(1)],
    };

    const result = applyOp(custom, 'round.setType', { round: { id: 'n2' }, type: 'final' });
    expect(result.pkg.rounds[0]?.type).toBe('final');
    expectInverse(custom, result);
  });
});

describe('theme ops', () => {
  it('theme.add appends by default and honours index', () => {
    const pkg = createTestPackage();
    const appended = applyOp(pkg, 'theme.add', { round: { path: 'r1' }, name: 'New theme' });
    expect(appended.pkg.rounds[0]?.themes.at(-1)).toMatchObject({
      name: 'New theme',
      questions: [],
    });
    expect(appended.created).toEqual({ id: appended.pkg.rounds[0]?.themes.at(-1)?.id });
    expectInverse(pkg, appended);

    const first = applyOp(pkg, 'theme.add', { round: { id: 'n2' }, index: 0, name: 'First' });
    expect(first.pkg.rounds[0]?.themes[0]?.name).toBe('First');
    expectInverse(pkg, first);
  });

  it('theme.add validates the round kind and index', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'theme.add', { round: { id: 'n4' }, name: 'x' }),
      'node.wrongKind',
    );
    expectOpError(
      () => applyOp(pkg, 'theme.add', { round: { id: 'n2' }, index: 3, name: 'x' }),
      'index.outOfRange',
    );
  });

  it('theme.remove reverses with the complete subtree', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'theme.remove', { theme: { id: 'n3' } });
    expect(result.pkg.rounds[0]?.themes.map((theme) => theme.id)).toEqual(['n6']);
    expect(result.inverse).toMatchObject({
      op: '_theme.insert',
      params: { index: 0, theme: { id: 'n3' } },
    });
    expectInverse(pkg, result);
  });

  it('theme.move works inside a round and across rounds', () => {
    const pkg = createTestPackage();
    const inside = applyOp(pkg, 'theme.move', {
      theme: { id: 'n3' },
      toIndex: 1,
    });
    expect(inside.pkg.rounds[0]?.themes.map((theme) => theme.id)).toEqual(['n6', 'n3']);
    expectInverse(pkg, inside);

    const across = applyOp(pkg, 'theme.move', {
      theme: { id: 'n3' },
      toRound: { id: 'n8' },
    });
    expect(across.pkg.rounds[0]?.themes.map((theme) => theme.id)).toEqual(['n6']);
    expect(across.pkg.rounds[1]?.themes.map((theme) => theme.id)).toEqual(['n9', 'n3']);
    expectInverse(pkg, across);
  });

  it('theme.move rejects out-of-range targets', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'theme.move', { theme: { id: 'n3' }, toIndex: 2 }),
      'index.outOfRange',
    );
    expectOpError(
      () =>
        applyOp(pkg, 'theme.move', {
          theme: { id: 'n3' },
          toRound: { id: 'n8' },
          toIndex: 2,
        }),
      'index.outOfRange',
    );
  });

  it('theme.rename reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'theme.rename', { theme: { id: 'n6' }, name: 'Renamed' });
    expect(result.pkg.rounds[0]?.themes[1]?.name).toBe('Renamed');
    expectInverse(pkg, result);
  });
});

describe('question ops', () => {
  it('question.add builds text, answers, price and type', () => {
    const pkg = createTestPackage();
    const result = applyOp(
      pkg,
      'question.add',
      {
        theme: { path: 'r1.t1' },
        price: 250,
        type: 'secret',
        text: 'Question?',
        answers: ['One', 'Two'],
      },
      createOpContext(),
    );
    const question = result.pkg.rounds[0]?.themes[0]?.questions.at(-1);

    expect(question).toMatchObject({ price: 250, type: 'secret', right: ['One', 'Two'] });
    expect(question?.params).toEqual([
      {
        name: 'question',
        isRef: false,
        kind: 'content',
        items: [
          {
            type: 'text',
            value: 'Question?',
            isRef: false,
            placement: 'screen',
            durationMs: 0,
            waitForFinish: true,
          },
        ],
      },
    ]);
    expect(result.created).toEqual({ id: question?.id });
    expectInverse(pkg, result);
  });

  it('question.add defaults to price 0 and empty content', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.add', { theme: { id: 'n9' } });
    const question = result.pkg.rounds[1]?.themes[0]?.questions.at(-1);
    expect(question).toMatchObject({ price: 0, type: '', params: [], right: [] });
    expectInverse(pkg, result);
  });

  it('question.add validates kind and index', () => {
    const pkg = createTestPackage();
    expectOpError(() => applyOp(pkg, 'question.add', { theme: { id: 'n2' } }), 'node.wrongKind');
    expectOpError(
      () => applyOp(pkg, 'question.add', { theme: { id: 'n3' }, index: 3 }),
      'index.outOfRange',
    );
  });

  it('question.remove reverses with the complete subtree', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.remove', { question: { id: 'n5' } });
    expect(result.pkg.rounds[0]?.themes[0]?.questions.map((question) => question.id)).toEqual([
      'n4',
    ]);
    expect(result.inverse).toMatchObject({
      op: '_question.insert',
      params: { index: 1, question: { id: 'n5' } },
    });
    expectInverse(pkg, result);
  });

  it('question.duplicate copies the whole question with a new id and reverses', () => {
    const pkg = createTestPackage();
    const source = pkg.rounds[0]?.themes[0]?.questions[1];
    if (source === undefined) {
      throw new Error('Fixture must have a question');
    }

    const result = applyOp(
      pkg,
      'question.duplicate',
      { question: { id: source.id } },
      createOpContext(),
    );
    const questions = result.pkg.rounds[0]?.themes[0]?.questions ?? [];
    const copy = questions.at(-1);

    expect(questions).toHaveLength(3);
    expect(copy?.id).not.toBe(source.id);
    expect(copy).toMatchObject({
      price: source.price,
      type: source.type,
      info: source.info,
      script: source.script,
      params: source.params,
      right: source.right,
      wrong: source.wrong,
    });
    expect(result.created).toEqual({ id: copy?.id });
    expect(result.changed).toEqual([{ id: copy?.id }]);
    expectInverse(pkg, result);
  });

  it('question.duplicate honours toTheme and index', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.duplicate', {
      question: { id: 'n4' },
      toTheme: { id: 'n6' },
      index: 0,
    });
    const copy = result.pkg.rounds[0]?.themes[1]?.questions[0];
    expect(copy?.right).toEqual(['Right']);
    expect(copy?.id).not.toBe('n4');
    expectInverse(pkg, result);
  });

  it('question.duplicate reports missing, wrong-kind and out-of-range targets', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'question.duplicate', { question: { id: 'n999' } }),
      'node.notFound',
    );
    expectOpError(
      () => applyOp(pkg, 'question.duplicate', { question: { id: 'n3' } }),
      'node.wrongKind',
    );
    expectOpError(
      () => applyOp(pkg, 'question.duplicate', { question: { id: 'n4' }, index: 3 }),
      'index.outOfRange',
    );
  });

  it('question.move works inside a theme and across themes', () => {
    const pkg = createTestPackage();
    const inside = applyOp(pkg, 'question.move', {
      question: { id: 'n4' },
      toIndex: 1,
    });
    expect(inside.pkg.rounds[0]?.themes[0]?.questions.map((question) => question.id)).toEqual([
      'n5',
      'n4',
    ]);
    expectInverse(pkg, inside);

    const across = applyOp(pkg, 'question.move', {
      question: { id: 'n4' },
      toTheme: { id: 'n6' },
    });
    expect(across.pkg.rounds[0]?.themes[0]?.questions.map((question) => question.id)).toEqual([
      'n5',
    ]);
    expect(across.pkg.rounds[0]?.themes[1]?.questions.map((question) => question.id)).toEqual([
      'n7',
      'n4',
    ]);
    expectInverse(pkg, across);
  });

  it('question.move rejects out-of-range targets', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'question.move', { question: { id: 'n4' }, toIndex: 2 }),
      'index.outOfRange',
    );
  });
});

describe('batch', () => {
  it('applies ops in order and returns a reversed inverse batch', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'batch', {
      ops: [
        { op: 'round.rename', params: { round: { id: 'n2' }, name: 'Renamed' } },
        { op: 'theme.add', params: { round: { id: 'n2' }, name: 'Added' } },
      ],
    });

    expect(result.pkg.rounds[0]?.name).toBe('Renamed');
    expect(result.pkg.rounds[0]?.themes).toHaveLength(3);
    expect(result.inverse).toMatchObject({ op: 'batch' });
    expectInverse(pkg, result);
  });

  it('leaves the model unchanged when a middle op fails', () => {
    const pkg = deepFreeze(createTestPackage());
    const before = JSON.parse(JSON.stringify(pkg)) as Package;

    expectOpError(
      () =>
        applyOp(pkg, 'batch', {
          ops: [
            { op: 'round.rename', params: { round: { id: 'n2' }, name: 'Renamed' } },
            { op: 'round.rename', params: { round: { id: 'n999' }, name: 'Nope' } },
          ],
        }),
      'node.notFound',
    );

    expect(pkg).toEqual(before);
  });

  it('rejects malformed inner calls', () => {
    const pkg = createTestPackage();
    expectOpError(() => applyOp(pkg, 'batch', { ops: [{ params: {} }] }), 'op.invalidParams');
    expectOpError(
      () => applyOp(pkg, 'batch', { ops: [{ op: 'missing', params: {} }] }),
      'op.unknown',
    );
  });
});

describe('purity', () => {
  it('does not mutate a deeply frozen model', () => {
    const pkg = deepFreeze(createTestPackage());
    const ctx = createOpContext();

    const ops: Array<{ op: string; params: unknown }> = [
      { op: 'round.rename', params: { round: { id: 'n2' }, name: 'x' } },
      { op: 'theme.rename', params: { theme: { id: 'n3' }, name: 'y' } },
      { op: 'question.add', params: { theme: { id: 'n3' }, text: 'z' } },
      { op: 'round.remove', params: { round: { id: 'n8' } } },
    ];

    for (const call of ops) {
      const result = coreRegistry.apply(pkg, call, ctx);
      expect(result.pkg).not.toBe(pkg);
    }
  });
});
