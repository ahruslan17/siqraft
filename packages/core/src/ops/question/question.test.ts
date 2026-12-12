import { describe, expect, it } from 'vitest';

import type { MediaCategory } from '../../container/index.js';
import { contentParam, createTestPackage, textItem } from '../../model/test-fixtures.js';
import type { ContentItem, Package, Param, Question } from '../../model/types.js';
import { OpError } from '../errors.js';
import { coreRegistry } from '../registry.js';
import { applyOp, createOpContext, createdNodeId } from '../test-utils.js';
import type { OpResult } from '../types.js';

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

function addMedia(pkg: Package, category: MediaCategory, ...names: string[]): Package {
  const media = { ...pkg.media };
  media[category] = names.map((name) => ({
    name,
    size: 1,
    data: (): Uint8Array => new Uint8Array([0]),
  }));
  return { ...pkg, media };
}

function findParam(params: readonly Param[], name: string): Param | undefined {
  return params.find((param) => param.name === name);
}

function questionById(pkg: Package, id: string): Question {
  for (const round of pkg.rounds) {
    for (const theme of round.themes) {
      for (const question of theme.questions) {
        if (question.id === id) {
          return question;
        }
      }
    }
  }
  throw new Error(`Question not found: ${id}`);
}

/** Puts a stored `answer` content parameter on question n4. */
function withAnswerItems(pkg: Package, ...items: ContentItem[]): Package {
  return {
    ...pkg,
    rounds: pkg.rounds.map((round) => ({
      ...round,
      themes: round.themes.map((theme) => ({
        ...theme,
        questions: theme.questions.map((question) =>
          question.id === 'n4'
            ? { ...question, params: [...question.params, contentParam('answer', ...items)] }
            : question,
        ),
      })),
    })),
  };
}

function storedItem(type: string, value: string, isRef = true): ContentItem {
  return {
    type,
    value,
    isRef,
    placement: type === 'audio' ? 'background' : 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}

const C10_OPS = [
  'question.setPrice',
  'question.setType',
  'question.setTypeParams',
  'question.setContent',
  'question.setAnswerContent',
  'question.setAnswers',
  'question.setAnswerType',
  'question.setInfo',
  'theme.setInfo',
  'round.setInfo',
  'content.setText',
];

describe('question content registry', () => {
  it('registers every C10 op in coreRegistry', () => {
    const publicNames = coreRegistry.list().map((def) => def.name);
    for (const name of C10_OPS) {
      expect(publicNames).toContain(name);
    }
    expect(publicNames).not.toContain('_question.set');
    expect(coreRegistry.list({ includeInternal: true })).toContainEqual(
      expect.objectContaining({ name: '_question.set', internal: true }),
    );
  });

  it('describes every public op in English', () => {
    for (const name of C10_OPS) {
      const description = coreRegistry.get(name)?.description ?? '';
      expect(description.length).toBeGreaterThan(10);
    }
  });
});

describe('question.setPrice', () => {
  it('sets the price and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setPrice', { question: { id: 'n4' }, price: 500 });
    expect(questionById(result.pkg, 'n4').price).toBe(500);
    expect(result.changed).toEqual([{ id: 'n4' }]);
    expectInverse(pkg, result);
  });

  it('accepts -1 for an empty table cell', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setPrice', { question: { id: 'n4' }, price: -1 });
    expect(questionById(result.pkg, 'n4').price).toBe(-1);
    expectInverse(pkg, result);
  });

  it('rejects prices below -1 and missing nodes', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'question.setPrice', { question: { id: 'n4' }, price: -2 }),
      'op.invalidParams',
    );
    expectOpError(
      () => applyOp(pkg, 'question.setPrice', { question: { id: 'n999' }, price: 10 }),
      'node.notFound',
    );
  });
});

describe('question.setType', () => {
  it('changes the type and drops parameters of the previous type', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setType', { question: { id: 'n5' }, type: 'noRisk' });
    const updated = questionById(result.pkg, 'n5');
    expect(updated.type).toBe('noRisk');
    expect(updated.params.map((param) => param.name)).toEqual(['question']);
    expectInverse(pkg, result);
  });

  it('keeps parameters that the new type also uses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setType', {
      question: { id: 'n5' },
      type: 'secretPublicPrice',
    });
    expect(questionById(result.pkg, 'n5').params.map((param) => param.name)).toEqual([
      'theme',
      'price',
      'selectionMode',
      'question',
    ]);
    expectInverse(pkg, result);
  });

  it('drops parameters that the new type does not allow', () => {
    const ctx = createOpContext();
    const pkg = createTestPackage();
    const staked = applyOp(pkg, 'question.setType', { question: { id: 'n4' }, type: 'stake' }, ctx);
    const withVisibility = applyOp(
      staked.pkg,
      'question.setTypeParams',
      { question: { id: 'n4' }, stakeVisibility: 'visible' },
      ctx,
    );
    const result = applyOp(
      withVisibility.pkg,
      'question.setType',
      { question: { id: 'n4' }, type: 'secret' },
      ctx,
    );
    expect(questionById(result.pkg, 'n4').type).toBe('secret');
    expect(findParam(questionById(result.pkg, 'n4').params, 'stakeVisibility')).toBeUndefined();
    expectInverse(withVisibility.pkg, result);
  });

  it('is a reversible no-op when the type does not change', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setType', { question: { id: 'n5' }, type: 'secret' });
    expect(result.pkg).toEqual(pkg);
    expectInverse(pkg, result);
  });

  it('rejects unknown types and wrong node kinds', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'question.setType', { question: { id: 'n4' }, type: 'unknown' }),
      'op.invalidParams',
    );
    expectOpError(
      () => applyOp(pkg, 'question.setType', { question: { id: 'n3' }, type: 'noRisk' }),
      'node.wrongKind',
    );
  });
});

describe('question.setTypeParams', () => {
  it('writes secret parameters as simple and number-set values', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setTypeParams', {
      question: { id: 'n5' },
      theme: 'Another theme',
      price: { minimum: 100, maximum: 500, step: 50 },
      selectionMode: 'any',
    });
    const params = questionById(result.pkg, 'n5').params;
    expect(findParam(params, 'theme')).toMatchObject({ kind: 'simple', value: 'Another theme' });
    expect(findParam(params, 'price')).toEqual({
      name: 'price',
      isRef: false,
      kind: 'numberSet',
      minimum: 100,
      maximum: 500,
      step: 50,
    });
    expect(findParam(params, 'selectionMode')).toMatchObject({ kind: 'simple', value: 'any' });
    expectInverse(pkg, result);
  });

  it('writes and removes completionMode for forAll questions', () => {
    const ctx = createOpContext();
    const pkg = createTestPackage();
    const forAll = applyOp(
      pkg,
      'question.setType',
      { question: { id: 'n4' }, type: 'forAll' },
      ctx,
    );
    const set = applyOp(
      forAll.pkg,
      'question.setTypeParams',
      { question: { id: 'n4' }, completionMode: 'firstCorrect' },
      ctx,
    );
    expect(findParam(questionById(set.pkg, 'n4').params, 'completionMode')).toMatchObject({
      kind: 'simple',
      value: 'firstCorrect',
    });
    expectInverse(forAll.pkg, set);

    const removed = applyOp(
      set.pkg,
      'question.setTypeParams',
      { question: { id: 'n4' }, completionMode: null },
      ctx,
    );
    expect(findParam(questionById(removed.pkg, 'n4').params, 'completionMode')).toBeUndefined();
    expectInverse(set.pkg, removed);
  });

  it('writes stakeVisibility for stake questions', () => {
    const ctx = createOpContext();
    const pkg = createTestPackage();
    const staked = applyOp(pkg, 'question.setType', { question: { id: 'n4' }, type: 'stake' }, ctx);
    const result = applyOp(
      staked.pkg,
      'question.setTypeParams',
      { question: { id: 'n4' }, stakeVisibility: 'hidden' },
      ctx,
    );
    expect(findParam(questionById(result.pkg, 'n4').params, 'stakeVisibility')).toMatchObject({
      kind: 'simple',
      value: 'hidden',
    });
    expectInverse(staked.pkg, result);
  });

  it('rejects parameters that the current type does not use', () => {
    const pkg = createTestPackage();
    expectOpError(
      () =>
        applyOp(pkg, 'question.setTypeParams', {
          question: { id: 'n4' },
          theme: 'Nope',
        }),
      'op.paramNotAllowed',
    );
    expectOpError(
      () =>
        applyOp(pkg, 'question.setTypeParams', {
          question: { id: 'n5' },
          stakeVisibility: 'visible',
        }),
      'op.paramNotAllowed',
    );
    expectOpError(
      () =>
        applyOp(pkg, 'question.setTypeParams', {
          question: { id: 'n4' },
          completionMode: 'firstCorrect',
        }),
      'op.paramNotAllowed',
    );
  });
});

describe('question.setContent', () => {
  it('builds text and media items with defaults and reverses', () => {
    const pkg = addMedia(createTestPackage(), 'Images', 'pic.png');
    const result = applyOp(pkg, 'question.setContent', {
      question: { id: 'n4' },
      items: [
        { type: 'text', value: 'Body' },
        { type: 'image', value: 'pic.png', waitForFinish: false },
      ],
    });
    const param = findParam(questionById(result.pkg, 'n4').params, 'question');
    expect(param).toEqual({
      name: 'question',
      isRef: false,
      kind: 'content',
      items: [
        textItem('Body'),
        {
          type: 'image',
          value: 'pic.png',
          isRef: true,
          placement: 'screen',
          durationMs: 0,
          waitForFinish: false,
        },
      ],
    });
    expectInverse(pkg, result);
  });

  it('defaults audio to the background placement', () => {
    const pkg = addMedia(createTestPackage(), 'Audio', 'sound.mp3');
    const result = applyOp(pkg, 'question.setContent', {
      question: { id: 'n4' },
      items: [{ type: 'audio', value: 'sound.mp3' }],
    });
    const param = findParam(questionById(result.pkg, 'n4').params, 'question');
    expect(param).toMatchObject({
      kind: 'content',
      items: [{ type: 'audio', isRef: true, placement: 'background', durationMs: 0 }],
    });
    expectInverse(pkg, result);
  });

  it('removes the parameter when the list is empty', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setContent', { question: { id: 'n4' }, items: [] });
    expect(findParam(questionById(result.pkg, 'n4').params, 'question')).toBeUndefined();
    expectInverse(pkg, result);
  });

  it('reports missing media files', () => {
    const pkg = createTestPackage();
    expectOpError(
      () =>
        applyOp(pkg, 'question.setContent', {
          question: { id: 'n4' },
          items: [{ type: 'image', value: 'missing.png' }],
        }),
      'media.notFound',
    );
  });

  it('keeps external links only with an explicit flag', () => {
    const pkg = createTestPackage();
    const external = applyOp(pkg, 'question.setContent', {
      question: { id: 'n4' },
      items: [{ type: 'image', value: 'https://example.com/pic.png', external: true }],
    });
    expect(findParam(questionById(external.pkg, 'n4').params, 'question')).toMatchObject({
      kind: 'content',
      items: [{ type: 'image', isRef: false, value: 'https://example.com/pic.png' }],
    });
    expectInverse(pkg, external);

    expectOpError(
      () =>
        applyOp(pkg, 'question.setContent', {
          question: { id: 'n4' },
          items: [{ type: 'image', value: 'https://example.com/pic.png' }],
        }),
      'op.paramNotAllowed',
    );
    expectOpError(
      () =>
        applyOp(pkg, 'question.setContent', {
          question: { id: 'n4' },
          items: [{ type: 'text', value: 'text', external: true }],
        }),
      'op.paramNotAllowed',
    );
    expectOpError(
      () =>
        applyOp(pkg, 'question.setContent', {
          question: { id: 'n4' },
          items: [{ type: 'image', value: 'pic.png', external: true }],
        }),
      'op.paramNotAllowed',
    );
  });
});

describe('question.setAnswerContent', () => {
  it('writes the answer parameter and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setAnswerContent', {
      question: { id: 'n4' },
      items: [{ type: 'text', value: 'Shown after the answer' }],
    });
    expect(findParam(questionById(result.pkg, 'n4').params, 'answer')).toEqual({
      name: 'answer',
      isRef: false,
      kind: 'content',
      items: [textItem('Shown after the answer')],
    });
    expectInverse(pkg, result);
  });

  it('keeps a stored media item whose file is missing', () => {
    const missing = storedItem('image', 'missing.png');
    const pkg = withAnswerItems(createTestPackage(), textItem('Keep'), missing);

    const removed = applyOp(pkg, 'question.setAnswerContent', {
      question: { id: 'n4' },
      items: [{ type: 'text', value: 'Keep' }],
    });
    expect(findParam(questionById(removed.pkg, 'n4').params, 'answer')).toEqual({
      name: 'answer',
      isRef: false,
      kind: 'content',
      items: [textItem('Keep')],
    });
    expectInverse(pkg, removed);

    const reordered = applyOp(pkg, 'question.setAnswerContent', {
      question: { id: 'n4' },
      items: [
        { type: 'image', value: 'missing.png' },
        { type: 'text', value: 'Keep' },
      ],
    });
    expect(findParam(questionById(reordered.pkg, 'n4').params, 'answer')).toEqual({
      name: 'answer',
      isRef: false,
      kind: 'content',
      items: [missing, textItem('Keep')],
    });
    expectInverse(pkg, reordered);
  });

  it('keeps a stored external item whose link is not http(s)', () => {
    const stored = storedItem('image', 'ftp://example.com/pic.png', false);
    const pkg = withAnswerItems(createTestPackage(), stored);

    const result = applyOp(pkg, 'question.setAnswerContent', {
      question: { id: 'n4' },
      items: [{ type: 'image', value: 'ftp://example.com/pic.png', external: true }],
    });
    expect(findParam(questionById(result.pkg, 'n4').params, 'answer')).toMatchObject({
      kind: 'content',
      items: [stored],
    });
    expectInverse(pkg, result);
  });

  it('keeps a stored item whose type would not pass media validation', () => {
    const stored = storedItem('html', 'legacy.html');
    const pkg = withAnswerItems(createTestPackage(), stored);

    const result = applyOp(pkg, 'question.setAnswerContent', {
      question: { id: 'n4' },
      items: [{ type: 'html', value: 'legacy.html' }],
    });
    expect(findParam(questionById(result.pkg, 'n4').params, 'answer')).toMatchObject({
      kind: 'content',
      items: [stored],
    });
    expectInverse(pkg, result);
  });

  it('still rejects a new item whose media file is missing', () => {
    const pkg = withAnswerItems(createTestPackage(), storedItem('image', 'missing.png'));
    expectOpError(
      () =>
        applyOp(pkg, 'question.setAnswerContent', {
          question: { id: 'n4' },
          items: [
            { type: 'image', value: 'missing.png' },
            { type: 'image', value: 'other.png' },
          ],
        }),
      'media.notFound',
    );
  });
});

describe('question.setAnswers', () => {
  it('drops empty strings and replaces both lists', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setAnswers', {
      question: { id: 'n4' },
      right: ['One', '', 'Two'],
      wrong: ['Wrong', ''],
    });
    const updated = questionById(result.pkg, 'n4');
    expect(updated.right).toEqual(['One', 'Two']);
    expect(updated.wrong).toEqual(['Wrong']);
    expectInverse(pkg, result);
  });

  it('keeps wrong answers when the list is omitted', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setAnswers', {
      question: { id: 'n5' },
      right: ['Only right'],
    });
    expect(questionById(result.pkg, 'n5').wrong).toEqual(['Wrong']);
    expectInverse(pkg, result);
  });

  it('requires at least one non-empty right answer', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'question.setAnswers', { question: { id: 'n4' }, right: [] }),
      'op.rightRequired',
    );
    expectOpError(
      () => applyOp(pkg, 'question.setAnswers', { question: { id: 'n4' }, right: [''] }),
      'op.rightRequired',
    );
  });
});

describe('question.setAnswerType', () => {
  it('builds labelled select options and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setAnswerType', {
      question: { id: 'n4' },
      answerType: 'select',
      options: ['One', 'Two'],
    });
    const params = questionById(result.pkg, 'n4').params;
    expect(findParam(params, 'answerType')).toMatchObject({ kind: 'simple', value: 'select' });
    expect(findParam(params, 'answerOptions')).toEqual({
      name: 'answerOptions',
      isRef: false,
      kind: 'group',
      params: [
        {
          name: 'A',
          isRef: false,
          kind: 'content',
          items: [textItem('One')],
        },
        {
          name: 'B',
          isRef: false,
          kind: 'content',
          items: [textItem('Two')],
        },
      ],
    });
    expectInverse(pkg, result);
  });

  it('writes a numeric deviation', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setAnswerType', {
      question: { id: 'n4' },
      answerType: 'number',
      deviation: 5,
    });
    expect(findParam(questionById(result.pkg, 'n4').params, 'answerDeviation')).toMatchObject({
      kind: 'simple',
      value: '5',
    });
    expectInverse(pkg, result);
  });

  it('removes the answer type parameters with null', () => {
    const ctx = createOpContext();
    const pkg = createTestPackage();
    const selected = applyOp(
      pkg,
      'question.setAnswerType',
      { question: { id: 'n4' }, answerType: 'select', options: ['One', 'Two'] },
      ctx,
    );
    const result = applyOp(
      selected.pkg,
      'question.setAnswerType',
      { question: { id: 'n4' }, answerType: null },
      ctx,
    );
    const params = questionById(result.pkg, 'n4').params;
    expect(findParam(params, 'answerType')).toBeUndefined();
    expect(findParam(params, 'answerOptions')).toBeUndefined();
    expect(findParam(params, 'answerDeviation')).toBeUndefined();
    expectInverse(selected.pkg, result);
  });

  it('represents the default text answer by removing the parameter', () => {
    const ctx = createOpContext();
    const pkg = createTestPackage();
    const selected = applyOp(
      pkg,
      'question.setAnswerType',
      { question: { id: 'n4' }, answerType: 'select', options: ['One', 'Two'] },
      ctx,
    );
    const text = applyOp(
      selected.pkg,
      'question.setAnswerType',
      { question: { id: 'n4' }, answerType: 'text' },
      ctx,
    );
    const params = questionById(text.pkg, 'n4').params;
    expect(findParam(params, 'answerType')).toBeUndefined();
    expect(findParam(params, 'answerOptions')).toBeUndefined();
    expectInverse(selected.pkg, text);

    const fromDefault = applyOp(
      pkg,
      'question.setAnswerType',
      { question: { id: 'n4' }, answerType: 'text' },
      ctx,
    );
    expect(findParam(questionById(fromDefault.pkg, 'n4').params, 'answerType')).toBeUndefined();
  });

  it('rejects parameters that do not match the answer type', () => {
    const pkg = createTestPackage();
    expectOpError(
      () =>
        applyOp(pkg, 'question.setAnswerType', {
          question: { id: 'n4' },
          answerType: 'text',
          options: ['One'],
        }),
      'op.paramNotAllowed',
    );
    expectOpError(
      () =>
        applyOp(pkg, 'question.setAnswerType', {
          question: { id: 'n4' },
          answerType: 'select',
          deviation: 3,
        }),
      'op.paramNotAllowed',
    );
    expectOpError(
      () =>
        applyOp(pkg, 'question.setAnswerType', {
          question: { id: 'n4' },
          answerType: null,
          options: ['One'],
        }),
      'op.paramNotAllowed',
    );
  });
});

describe('info ops', () => {
  it('updates question info partially and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.setInfo', {
      node: { id: 'n4' },
      authors: ['Author'],
      comments: 'Comment',
    });
    expect(questionById(result.pkg, 'n4').info).toEqual({
      authors: ['Author'],
      sources: [],
      comments: 'Comment',
      showmanComments: '',
    });
    expectInverse(pkg, result);
  });

  it('updates theme info partially and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'theme.setInfo', {
      node: { id: 'n3' },
      comments: 'Theme comment',
    });
    expect(result.pkg.rounds[0]?.themes[0]?.info).toEqual({
      authors: [],
      sources: [],
      comments: 'Theme comment',
      showmanComments: '',
    });
    expectInverse(pkg, result);
  });

  it('updates round info partially and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'round.setInfo', {
      node: { id: 'n2' },
      showmanComments: 'Showman',
    });
    expect(result.pkg.rounds[0]?.info).toEqual({
      authors: [],
      sources: [],
      comments: '',
      showmanComments: 'Showman',
    });
    expectInverse(pkg, result);
  });

  it('rejects a node of the wrong kind', () => {
    const pkg = createTestPackage();
    expectOpError(
      () => applyOp(pkg, 'question.setInfo', { node: { id: 'n3' }, comments: 'x' }),
      'node.wrongKind',
    );
  });
});

describe('content.setText', () => {
  it('replaces one text item and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'content.setText', {
      question: { id: 'n4' },
      param: 'question',
      index: 0,
      text: 'Edited',
    });
    expect(findParam(questionById(result.pkg, 'n4').params, 'question')).toEqual({
      name: 'question',
      isRef: false,
      kind: 'content',
      items: [textItem('Edited')],
    });
    expectInverse(pkg, result);
  });

  it('reports a missing parameter', () => {
    const pkg = createTestPackage();
    expectOpError(
      () =>
        applyOp(pkg, 'content.setText', {
          question: { id: 'n7' },
          param: 'answer',
          index: 0,
          text: 'x',
        }),
      'param.notFound',
    );
  });

  it('reports out-of-range indexes', () => {
    const pkg = createTestPackage();
    expectOpError(
      () =>
        applyOp(pkg, 'content.setText', {
          question: { id: 'n4' },
          param: 'question',
          index: 2,
          text: 'x',
        }),
      'index.outOfRange',
    );
  });

  it('rejects non-text items and non-content parameters', () => {
    const ctx = createOpContext();
    const base = addMedia(createTestPackage(), 'Images', 'pic.png');
    const withImage = applyOp(
      base,
      'question.setContent',
      { question: { id: 'n4' }, items: [{ type: 'image', value: 'pic.png' }] },
      ctx,
    );
    expectOpError(
      () =>
        applyOp(withImage.pkg, 'content.setText', {
          question: { id: 'n4' },
          param: 'question',
          index: 0,
          text: 'x',
        }),
      'item.notText',
    );

    const first = createTestPackage().rounds[0]?.themes[0]?.questions[0];
    if (first === undefined) {
      throw new Error('Fixture must have a question');
    }
    const basePackage = createTestPackage();
    const simpleParamPackage: Package = {
      ...basePackage,
      rounds: [
        {
          id: 'n2',
          name: 'Round One',
          type: 'standart',
          info: first.info,
          themes: [
            {
              id: 'n3',
              name: 'Theme A',
              info: first.info,
              questions: [
                {
                  ...first,
                  params: [{ name: 'question', isRef: false, kind: 'simple', value: 'x' }],
                },
              ],
            },
          ],
        },
      ],
    };
    expectOpError(
      () =>
        applyOp(simpleParamPackage, 'content.setText', {
          question: { id: first.id },
          param: 'question',
          index: 0,
          text: 'x',
        }),
      'param.notContent',
    );
  });
});

describe('question.add price default', () => {
  it('uses the most expensive question in the theme plus 100', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'question.add', { theme: { id: 'n3' } }, createOpContext());
    expect(result.pkg.rounds[0]?.themes[0]?.questions.at(-1)?.price).toBe(300);
  });

  it('uses 100 in an empty theme', () => {
    const ctx = createOpContext();
    const pkg = createTestPackage();
    const withTheme = applyOp(pkg, 'theme.add', { round: { id: 'n2' }, name: 'Empty' }, ctx);
    const added = applyOp(
      withTheme.pkg,
      'question.add',
      { theme: { id: createdNodeId(withTheme) } },
      ctx,
    );
    expect(added.pkg.rounds[0]?.themes.at(-1)?.questions[0]?.price).toBe(100);
  });

  it('uses 0 in a final round and honours an explicit price', () => {
    const pkg = createTestPackage();
    const final = applyOp(pkg, 'question.add', { theme: { id: 'n9' } }, createOpContext());
    expect(final.pkg.rounds[1]?.themes[0]?.questions.at(-1)?.price).toBe(0);

    const explicit = applyOp(
      pkg,
      'question.add',
      { theme: { id: 'n3' }, price: 50 },
      createOpContext(),
    );
    expect(explicit.pkg.rounds[0]?.themes[0]?.questions.at(-1)?.price).toBe(50);
  });
});
