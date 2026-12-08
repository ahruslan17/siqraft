import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-structure-'));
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

function createdPath(result: Mutation): string | undefined {
  const created = result.created;
  return created === undefined || 'category' in created ? undefined : created.path;
}

function backend(file: string, options: { readonly dryRun?: boolean } = {}): FileBackend {
  return FileBackend.open({
    file,
    ...(options.dryRun === true ? { dryRun: true } : {}),
  });
}

async function run(
  file: string,
  id: string,
  params: unknown,
  options: { readonly dryRun?: boolean } = {},
): Promise<CommandResult> {
  const definition = commandRegistry.get(id);
  expect(definition, id).toBeDefined();
  return commandRegistry.run(definition!, backend(file, options), params);
}

async function mutate(file: string, id: string, params: unknown): Promise<Mutation> {
  const result = await run(file, id, params);
  expect(result.kind).toBe('mutation');
  return result as Mutation;
}

describe('round commands', () => {
  it('adds a round at the end and at a 1-based position', async () => {
    const file = workspace();

    const appended = await mutate(file, 'round add', { name: 'R2' });
    expect(createdPath(appended)).toBe('r2');

    const inserted = await mutate(file, 'round add', { name: 'R0', at: 1, final: true });
    expect(createdPath(inserted)).toBe('r1');

    const saved = backend(file);
    expect(saved.pkg.rounds.map((round) => round.name)).toEqual(['R0', '1-й', 'R2']);
    expect(saved.pkg.rounds[0]?.type).toBe('final');
  });

  it('renames, moves, changes type and removes a round', async () => {
    const file = workspace();
    await mutate(file, 'round add', { name: 'R2' });

    const renamed = await mutate(file, 'round rename', { ref: 'r2', name: 'Второй' });
    expect(renamed.changed.map((ref) => ref.path)).toEqual(['r2']);

    const moved = await mutate(file, 'round move', { ref: 'r2', to: 1 });
    expect(moved.changed.map((ref) => ref.path)).toContain('r1');
    expect(backend(file).pkg.rounds[0]?.name).toBe('Второй');

    const standard = await mutate(file, 'round set-type', { ref: 'r1', type: 'final' });
    expect(standard.changed.map((ref) => ref.path)).toEqual(['r1']);
    expect(backend(file).pkg.rounds[0]?.type).toBe('final');

    await mutate(file, 'round set-type', { ref: 'r1', type: 'standard' });
    expect(backend(file).pkg.rounds[0]?.type).toBe('standart');

    const removed = await mutate(file, 'round remove', { ref: 'r2' });
    expect(removed.changed.length).toBeGreaterThan(0);
    expect(backend(file).pkg.rounds).toHaveLength(1);
  });
});

describe('theme commands', () => {
  it('adds a theme at the end and at a 1-based position', async () => {
    const file = workspace();

    const appended = await mutate(file, 'theme add', { round: 'r1', name: 'T2' });
    expect(createdPath(appended)).toBe('r1.t2');

    const inserted = await mutate(file, 'theme add', { round: 'r1', name: 'T0', at: 1 });
    expect(createdPath(inserted)).toBe('r1.t1');
    expect(backend(file).pkg.rounds[0]?.themes.map((theme) => theme.name)).toEqual([
      'T0',
      '1',
      'T2',
    ]);
  });

  it('renames, moves and removes a theme', async () => {
    const file = workspace();
    await mutate(file, 'theme add', { round: 'r1', name: 'T2' });

    const renamed = await mutate(file, 'theme rename', { ref: 'r1.t2', name: 'Другая' });
    expect(renamed.changed.map((ref) => ref.path)).toEqual(['r1.t2']);

    const moved = await mutate(file, 'theme move', { ref: 'r1.t2', at: 1 });
    expect(moved.changed.map((ref) => ref.path)).toContain('r1.t1');
    expect(backend(file).pkg.rounds[0]?.themes[0]?.name).toBe('Другая');

    await mutate(file, 'theme remove', { ref: 'r1.t1' });
    expect(backend(file).pkg.rounds[0]?.themes.map((theme) => theme.name)).toEqual(['1']);
  });

  it('duplicates a theme with questions, content and info', async () => {
    const file = workspace();
    const source = backend(file).pkg.rounds[0]?.themes[0];
    expect(source).toBeDefined();

    const duplicated = await mutate(file, 'theme duplicate', { ref: 'r1.t1' });
    expect(createdPath(duplicated)).toBe('r1.t2');
    const copy = backend(file).pkg.rounds[0]?.themes[1];
    expect(copy?.name).toBe(source?.name);
    expect(copy?.info).toEqual(source?.info);
    expect(copy?.questions.map((question) => question.price)).toEqual(
      source?.questions.map((question) => question.price),
    );
    expect(copy?.questions.map((question) => question.params)).toEqual(
      source?.questions.map((question) => question.params),
    );
  });

  it('duplicates a theme into another round at a 1-based position', async () => {
    const file = workspace();
    await mutate(file, 'round add', { name: 'R2' });
    const source = backend(file).pkg.rounds[0]?.themes[0];

    const duplicated = await mutate(file, 'theme duplicate', {
      ref: 'r1.t1',
      toRound: 'r2',
      at: 1,
    });
    expect(createdPath(duplicated)).toBe('r2.t1');
    const copy = backend(file).pkg.rounds[1]?.themes[0];
    expect(copy?.name).toBe(source?.name);
    expect(copy?.questions).toHaveLength(source?.questions.length ?? -1);
  });

  it('moves a theme to another round', async () => {
    const file = workspace();
    await mutate(file, 'round add', { name: 'R2' });
    await mutate(file, 'theme add', { round: 'r2', name: 'Keep' });

    const moved = await mutate(file, 'theme move', { ref: 'r1.t1', toRound: 'r2' });
    expect(moved.changed.map((ref) => ref.path)).toContain('r2.t2');
    expect(backend(file).pkg.rounds[0]?.themes).toHaveLength(0);
    expect(backend(file).pkg.rounds[1]?.themes.map((theme) => theme.name)).toEqual(['Keep', '1']);
  });
});

describe('question commands', () => {
  it('adds a question with price, type, text and answers', async () => {
    const file = workspace();

    const added = await mutate(file, 'question add', {
      theme: 'r1.t1',
      price: 500,
      type: 'stake',
      text: 'Сколько?',
      answers: ['3'],
      wrong: ['2'],
    });
    expect(createdPath(added)).toBe('r1.t1.q3');
    expect(added.changed.map((ref) => ref.path)).toEqual(['r1.t1.q3']);

    const question = backend(file).pkg.rounds[0]?.themes[0]?.questions[2];
    expect(question).toMatchObject({ price: 500, type: 'stake', right: ['3'], wrong: ['2'] });
    expect(question?.params[0]).toMatchObject({
      name: 'question',
      items: [expect.objectContaining({ type: 'text', value: 'Сколько?' })],
    });
  });

  it('maps every human question type name to the model code', async () => {
    const file = workspace();
    const types = [
      ['simple', ''],
      ['stake', 'stake'],
      ['stake-all', 'stakeAll'],
      ['secret', 'secret'],
      ['secret-public-price', 'secretPublicPrice'],
      ['secret-no-question', 'secretNoQuestion'],
      ['no-risk', 'noRisk'],
      ['for-all', 'forAll'],
    ] as const;

    for (const [name, code] of types) {
      await mutate(file, 'question add', {
        theme: 'r1.t1',
        type: name,
        price: 100,
        answers: ['A'],
      });
      const questions = backend(file).pkg.rounds[0]?.themes[0]?.questions ?? [];
      expect(questions.at(-1)?.type).toBe(code);
    }
  });

  it('inserts a question at a 1-based position', async () => {
    const file = workspace();
    await mutate(file, 'question add', { theme: 'r1.t1', text: 'Первый', at: 1 });
    expect(backend(file).pkg.rounds[0]?.themes[0]?.questions[0]?.price).toBe(101);
    expect(backend(file).pkg.rounds[0]?.themes[0]?.questions).toHaveLength(3);
  });

  it('duplicates a question with all its content', async () => {
    const file = workspace();
    const before = backend(file).pkg.rounds[0]?.themes[0]?.questions[0];
    expect(before).toBeDefined();

    const duplicated = await mutate(file, 'question duplicate', { ref: 'r1.t1.q1' });
    expect(createdPath(duplicated)).toBe('r1.t1.q3');

    const copy = backend(file).pkg.rounds[0]?.themes[0]?.questions[2];
    expect(copy).toMatchObject({
      price: before!.price,
      type: before!.type,
      info: before!.info,
      script: before!.script,
      params: before!.params,
      right: before!.right,
      wrong: before!.wrong,
    });
    expect(copy?.id).not.toBe(before!.id);
  });

  it('duplicates a question into another theme at a 1-based position', async () => {
    const file = workspace();
    await mutate(file, 'theme add', { round: 'r1', name: 'T2' });

    const duplicated = await mutate(file, 'question duplicate', {
      ref: 'r1.t1.q1',
      toTheme: 'r1.t2',
      at: 1,
    });
    expect(createdPath(duplicated)).toBe('r1.t2.q1');
    expect(backend(file).pkg.rounds[0]?.themes[1]?.questions[0]?.right).toEqual(['Answer']);
  });

  it('moves a question inside a theme and to another theme', async () => {
    const file = workspace();

    const moved = await mutate(file, 'question move', { ref: 'r1.t1.q1', at: 2 });
    expect(moved.changed.map((ref) => ref.path)).toContain('r1.t1.q2');
    expect(backend(file).pkg.rounds[0]?.themes[0]?.questions.map((q) => q.right)).toEqual([
      ['1'],
      ['Answer'],
    ]);

    await mutate(file, 'theme add', { round: 'r1', name: 'T2' });
    const crossed = await mutate(file, 'question move', {
      ref: 'r1.t1.q2',
      toTheme: 'r1.t2',
    });
    expect(crossed.changed.map((ref) => ref.path)).toContain('r1.t2.q1');
    expect(backend(file).pkg.rounds[0]?.themes[1]?.questions[0]?.right).toEqual(['Answer']);
  });

  it('removes a question', async () => {
    const file = workspace();
    const removed = await mutate(file, 'question remove', { ref: 'r1.t1.q1' });
    expect(removed.changed.map((ref) => ref.path)).toEqual(['r1.t1']);
    expect(backend(file).pkg.rounds[0]?.themes[0]?.questions).toHaveLength(1);
  });
});

describe('structure command failures', () => {
  it('lists the nearest paths for a missing reference', async () => {
    const file = workspace();
    const definition = commandRegistry.get('round rename');
    const error = (await commandRegistry
      .run(definition!, backend(file), { ref: 'r9', name: 'X' })
      .catch((caught: unknown) => caught)) as CommandError;
    expect(error).toMatchObject({ code: 'node.notFound', nearby: ['r1'] });
    expect(error.hint).toContain('r1');
  });

  it('reports a wrong node kind with a hint and see', async () => {
    const file = workspace();
    const definition = commandRegistry.get('theme add');
    await expect(
      commandRegistry.run(definition!, backend(file), { round: 'r1.t1', name: 'X' }),
    ).rejects.toMatchObject({
      code: 'node.wrongKind',
      see: 'siqraft help theme add',
    });
  });

  it('reports an out-of-range 1-based position with a hint', async () => {
    const file = workspace();
    const definition = commandRegistry.get('round add');
    await expect(
      commandRegistry.run(definition!, backend(file), { name: 'R2', at: 99 }),
    ).rejects.toMatchObject({
      code: 'index.outOfRange',
      hint: 'Use a 1-based position from 1 to 2.',
      see: 'siqraft help round add',
    });
  });

  it('rejects a non-positive position through the schema hint', async () => {
    const file = workspace();
    const definition = commandRegistry.get('round add');
    const error = (await commandRegistry
      .run(definition!, backend(file), { name: 'R2', at: 0 })
      .catch((caught: unknown) => caught)) as CommandError;
    expect(error.code).toBe('args.at');
    expect(error.hint).toContain('siqraft help round add');
  });

  it('refuses wrong answers without a right answer', async () => {
    const file = workspace();
    const definition = commandRegistry.get('question add');
    await expect(
      commandRegistry.run(definition!, backend(file), {
        theme: 'r1.t1',
        wrong: ['2'],
      }),
    ).rejects.toMatchObject({
      code: 'args.wrong',
      see: 'siqraft help question add',
    });
  });
});

describe('file-mode writes', () => {
  it('writes the file on every mutation', async () => {
    const file = workspace();
    const before = readFileSync(file);
    await mutate(file, 'round add', { name: 'R2' });
    expect(readFileSync(file).equals(before)).toBe(false);
  });

  it('does not write with dryRun', async () => {
    const file = workspace();
    const before = readFileSync(file);
    const result = await run(file, 'round add', { name: 'R2' }, { dryRun: true });
    expect(result.kind).toBe('mutation');
    expect(readFileSync(file).equals(before)).toBe(true);
  });
});
