import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { FileBackend } from './backend.js';
import type { CommandResult } from './command.js';
import type { CommandError } from './errors.js';
import { commandRegistry } from './registry.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));

const directories: string[] = [];

function workspace(): string {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-question-'));
  directories.push(directory);
  const file = join(directory, 'pack.siq');
  copyFileSync(FIXTURE, file);
  return file;
}

afterEach(() => {
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory !== undefined) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

type Mutation = Extract<CommandResult, { kind: 'mutation' }>;

function backend(file: string): FileBackend {
  return FileBackend.open({ file });
}

async function mutate(file: string, id: string, params: unknown): Promise<Mutation> {
  const definition = commandRegistry.get(id);
  expect(definition, id).toBeDefined();
  const result = await commandRegistry.run(definition!, backend(file), params);
  expect(result.kind).toBe('mutation');
  return result as Mutation;
}

async function failure(file: string, id: string, params: unknown): Promise<CommandError> {
  const definition = commandRegistry.get(id);
  expect(definition, id).toBeDefined();
  return (await commandRegistry
    .run(definition!, backend(file), params)
    .catch((caught: unknown) => caught)) as CommandError;
}

function question(file: string, path: string) {
  return backend(file).pkg.rounds[0]?.themes[0]?.questions[Number(path.slice(1)) - 1];
}

describe('question set-price', () => {
  it('sets a price and stores -1 for an empty cell', async () => {
    const file = workspace();
    const changed = await mutate(file, 'question set-price', { ref: 'r1.t1.q1', price: 300 });
    expect(changed.changed.map((ref) => ref.path)).toEqual(['r1.t1.q1']);
    expect(question(file, 'q1')?.price).toBe(300);

    await mutate(file, 'question set-price', { ref: 'r1.t1.q1', price: 'empty' });
    expect(question(file, 'q1')?.price).toBe(-1);
  });
});

describe('question set-type', () => {
  it('maps the human type and writes type parameters as a batch', async () => {
    const file = workspace();
    await mutate(file, 'question set-type', {
      ref: 'r1.t1.q2',
      type: 'secret',
      themeName: 'Новая тема',
      min: 100,
      max: 500,
      step: 100,
      selectionMode: 'any',
    });

    const updated = question(file, 'q2');
    expect(updated?.type).toBe('secret');
    expect(updated?.params).toContainEqual(
      expect.objectContaining({ name: 'theme', kind: 'simple', value: 'Новая тема' }),
    );
    expect(updated?.params).toContainEqual(
      expect.objectContaining({ name: 'price', kind: 'numberSet', minimum: 100, maximum: 500 }),
    );
  });

  it('refuses flags that the chosen type does not use', async () => {
    const file = workspace();
    const error = await failure(file, 'question set-type', {
      ref: 'r1.t1.q1',
      type: 'stake',
      themeName: 'x',
    });
    expect(error).toMatchObject({ code: 'args.flagNotAllowed' });
    expect(error.hint).toContain('--stake-visibility');
  });

  it('requires the whole price range', async () => {
    const file = workspace();
    const error = await failure(file, 'question set-type', {
      ref: 'r1.t1.q1',
      type: 'secret',
      min: 100,
    });
    expect(error).toMatchObject({ code: 'args.priceRange' });
  });
});

describe('question set-text', () => {
  it('replaces the first text item of the question body', async () => {
    const file = workspace();
    await mutate(file, 'question set-text', { ref: 'r1.t1.q1', text: 'Новый текст' });
    const param = question(file, 'q1')?.params[0];
    expect(param).toMatchObject({ name: 'question', kind: 'content' });
    if (param?.kind === 'content') {
      expect(param.items.some((item) => item.type === 'text' && item.value === 'Новый текст')).toBe(
        true,
      );
    }
  });

  it('creates a text item and edits the answer part', async () => {
    const file = workspace();
    await mutate(file, 'question set-text', {
      ref: 'r1.t1.q2',
      text: 'После ответа',
      answerPart: true,
    });
    expect(question(file, 'q2')?.params.find((param) => param.name === 'answer')).toMatchObject({
      kind: 'content',
      items: [expect.objectContaining({ type: 'text', value: 'После ответа' })],
    });
  });
});

describe('question set-content', () => {
  it('keeps argv order across mixed repeated flags and externalises URLs', async () => {
    const file = workspace();
    await mutate(file, 'question set-content', {
      ref: 'r1.t1.q1',
      order: [
        { flag: '--text', value: 'Первый' },
        { flag: '--image', value: 'https://example.com/pic.png' },
        { flag: '--text', value: 'Второй' },
      ],
    });

    const param = question(file, 'q1')?.params.find((candidate) => candidate.name === 'question');
    expect(param).toMatchObject({
      kind: 'content',
      items: [
        expect.objectContaining({ type: 'text', value: 'Первый' }),
        expect.objectContaining({
          type: 'image',
          isRef: false,
          value: 'https://example.com/pic.png',
        }),
        expect.objectContaining({ type: 'text', value: 'Второй' }),
      ],
    });
  });

  it('reads items from --items the JSON file', async () => {
    const file = workspace();
    const items = join(file, '..', 'items.json');
    writeFileSync(items, JSON.stringify([{ type: 'text', value: 'Из файла' }]));

    await mutate(file, 'question set-content', { ref: 'r1.t1.q1', itemsFile: `@${items}` });
    expect(
      question(file, 'q1')?.params.find((candidate) => candidate.name === 'question'),
    ).toMatchObject({
      kind: 'content',
      items: [expect.objectContaining({ type: 'text', value: 'Из файла' })],
    });
  });

  it('reports a missing media name with a media add hint', async () => {
    const file = workspace();
    const error = await failure(file, 'question set-content', {
      ref: 'r1.t1.q1',
      order: [{ flag: '--audio', value: 'missing.mp3' }],
    });
    expect(error).toMatchObject({ code: 'media.notFound' });
    expect(error.hint).toContain('media add');
  });

  it('replaces the answer content', async () => {
    const file = workspace();
    await mutate(file, 'question set-answer-content', {
      ref: 'r1.t1.q1',
      order: [{ flag: '--text', value: 'Ответный текст' }],
    });
    expect(
      question(file, 'q1')?.params.find((candidate) => candidate.name === 'answer'),
    ).toMatchObject({
      kind: 'content',
      items: [expect.objectContaining({ type: 'text', value: 'Ответный текст' })],
    });
  });
});

describe('question set-answers', () => {
  it('replaces both lists and clears wrong answers', async () => {
    const file = workspace();
    await mutate(file, 'question set-answers', {
      ref: 'r1.t1.q1',
      right: ['Один', 'Два'],
      wrong: ['Три'],
    });
    expect(question(file, 'q1')).toMatchObject({ right: ['Один', 'Два'], wrong: ['Три'] });

    await mutate(file, 'question set-answers', {
      ref: 'r1.t1.q1',
      right: ['Один'],
      clearWrong: true,
    });
    expect(question(file, 'q1')).toMatchObject({ right: ['Один'], wrong: [] });
  });
});

describe('question set-answer-type', () => {
  it('builds select options and clears them', async () => {
    const file = workspace();
    await mutate(file, 'question set-answer-type', {
      ref: 'r1.t1.q1',
      answerType: 'select',
      option: ['A', 'B'],
    });
    expect(question(file, 'q1')?.params).toContainEqual(
      expect.objectContaining({ name: 'answerOptions', kind: 'group' }),
    );

    await mutate(file, 'question set-answer-type', {
      ref: 'r1.t1.q1',
      answerType: 'select',
      clearOption: true,
    });
    expect(
      question(file, 'q1')?.params.find((candidate) => candidate.name === 'answerOptions'),
    ).toBeUndefined();
  });

  it('refuses --option for non-select answers', async () => {
    const file = workspace();
    const error = await failure(file, 'question set-answer-type', {
      ref: 'r1.t1.q1',
      answerType: 'number',
      option: ['A'],
    });
    expect(error).toMatchObject({ code: 'args.flagNotAllowed' });
  });
});

describe('set-info commands', () => {
  it('updates and clears question info', async () => {
    const file = workspace();
    await mutate(file, 'question set-info', {
      ref: 'r1.t1.q1',
      author: ['Автор'],
      comment: 'Комментарий',
    });
    expect(question(file, 'q1')?.info).toMatchObject({
      authors: ['Автор'],
      comments: 'Комментарий',
    });

    await mutate(file, 'question set-info', { ref: 'r1.t1.q1', clearAuthor: true });
    expect(question(file, 'q1')?.info.authors).toEqual([]);
  });

  it('updates theme and round info', async () => {
    const file = workspace();
    await mutate(file, 'theme set-info', { ref: 'r1.t1', source: ['Источник'] });
    expect(backend(file).pkg.rounds[0]?.themes[0]?.info.sources).toEqual(['Источник']);

    await mutate(file, 'round set-info', { ref: 'r1', showmanComment: 'Ведущему' });
    expect(backend(file).pkg.rounds[0]?.info.showmanComments).toBe('Ведущему');
  });

  it('rejects an empty patch', async () => {
    const file = workspace();
    const error = await failure(file, 'round set-info', { ref: 'r1' });
    expect(error).toMatchObject({ code: 'args.empty' });
  });
});

describe('question scenario', () => {
  it('builds stake, range, select and media questions that validate cleanly', async () => {
    const file = workspace();
    const target = backend(file);
    target.apply({
      op: 'media.add',
      params: { category: 'Audio', name: 'tone.mp3', data: new Uint8Array([0]) },
    });

    await mutate(file, 'question set-type', {
      ref: 'r1.t1.q1',
      type: 'stake',
      stakeVisibility: 'visible',
    });
    await mutate(file, 'question set-answers', { ref: 'r1.t1.q1', right: ['Ставка'] });

    await mutate(file, 'question set-type', {
      ref: 'r1.t1.q2',
      type: 'secret',
      themeName: 'Тема секрета',
      min: 100,
      max: 500,
      step: 100,
      selectionMode: 'any',
    });
    await mutate(file, 'question set-price', { ref: 'r1.t1.q2', price: 500 });

    const select = await mutate(file, 'question add', {
      theme: 'r1.t1',
      price: 300,
      text: 'Выберите вариант',
      answers: ['A'],
    });
    const created = select.created;
    expect(created !== undefined && 'path' in created ? created.path : undefined).toBe('r1.t1.q3');
    await mutate(file, 'question set-answer-type', {
      ref: 'r1.t1.q3',
      answerType: 'select',
      option: ['A', 'B'],
    });
    await mutate(file, 'question set-answers', { ref: 'r1.t1.q3', right: ['A'] });

    await mutate(file, 'question add', {
      theme: 'r1.t1',
      price: 400,
      answers: ['Ответ'],
    });
    await mutate(file, 'question set-content', {
      ref: 'r1.t1.q4',
      order: [
        { flag: '--image', value: 'https://example.com/scene.png' },
        { flag: '--audio', value: 'tone.mp3' },
      ],
    });

    const validate = commandRegistry.get('validate');
    const result = (await commandRegistry.run(validate!, backend(file), {})) as Extract<
      CommandResult,
      { kind: 'issues' }
    >;
    expect(result.kind).toBe('issues');
    expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  });
});
