import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { APPLY_EXAMPLE_SCRIPT } from './apply.js';
import { FileBackend } from './backend.js';
import { commandCliName, commandMcpName } from './command.js';
import type { CommandResult } from './command.js';
import { CommandError } from './errors.js';
import { commandRegistry } from './registry.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));
const FLAG = fileURLToPath(new URL('../../../fixtures/examples/media/flag.png', import.meta.url));
const APPLY = commandRegistry.get('apply');

type Mutation = Extract<CommandResult, { kind: 'mutation' }>;

const directories: string[] = [];

afterEach(() => {
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory !== undefined) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

function workspace(): { readonly file: string; readonly directory: string } {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-apply-'));
  directories.push(directory);
  const file = join(directory, 'pack.siq');
  copyFileSync(FIXTURE, file);
  FileBackend.open({ file }).mediaAdd({
    category: 'Images',
    name: 'flag.png',
    bytes: readFileSync(FLAG),
  });
  return { file, directory };
}

function writeScript(directory: string, script: unknown, name = 'script.json'): string {
  const path = join(directory, name);
  writeFileSync(path, JSON.stringify(script), 'utf8');
  return path;
}

async function run(file: string, script: string): Promise<Mutation> {
  expect(APPLY).toBeDefined();
  const result = await commandRegistry.run(APPLY!, FileBackend.open({ file }), { script });
  expect(result.kind).toBe('mutation');
  return result as Mutation;
}

async function runSteps(file: string, steps: unknown): Promise<Mutation> {
  expect(APPLY).toBeDefined();
  const result = await commandRegistry.run(APPLY!, FileBackend.open({ file }), { steps });
  expect(result.kind).toBe('mutation');
  return result as Mutation;
}

function bothParameters(script: string): object {
  return {
    script,
    steps: [{ cmd: 'theme add', args: { round: 'r1', name: 'Лишняя' } }],
  };
}

async function failureParams(file: string, params: object): Promise<CommandError> {
  expect(APPLY).toBeDefined();
  try {
    await commandRegistry.run(APPLY!, FileBackend.open({ file }), params);
  } catch (error) {
    expect(error).toBeInstanceOf(CommandError);
    return error as CommandError;
  }
  throw new Error('apply was expected to fail');
}

async function failure(file: string, script: string): Promise<CommandError> {
  expect(APPLY).toBeDefined();
  try {
    await commandRegistry.run(APPLY!, FileBackend.open({ file }), { script });
  } catch (error) {
    expect(error).toBeInstanceOf(CommandError);
    return error as CommandError;
  }
  throw new Error('apply was expected to fail');
}

describe('apply', () => {
  it('runs the help example as one transaction with per-step reports', async () => {
    const { file, directory } = workspace();
    // The help example names this file; writing it is what makes the example runnable.
    const script = writeScript(directory, APPLY_EXAMPLE_SCRIPT, 'presidents.json');

    expect(APPLY?.examples[0]?.cli).toBe(
      `siqraft apply --steps '${JSON.stringify(
        APPLY_EXAMPLE_SCRIPT,
      )}' --file fixtures/examples/example.siq`,
    );
    expect(APPLY?.examples[0]?.cli).toContain('"as":"pres"');
    expect(APPLY?.examples[0]?.cli).toContain('"$pres"');
    expect(APPLY?.examples[1]?.cli).toBe(
      'siqraft apply fixtures/examples/presidents.json --file fixtures/examples/example.siq',
    );
    const result = await run(file, script);

    expect(result.steps).toHaveLength(8);
    expect(result.steps?.[0]).toMatchObject({
      cmd: 'theme add',
      created: { path: 'r1.t2' },
    });
    expect(result.steps?.map((step) => step.cmd)).toEqual([
      'theme add',
      'question add',
      'question add',
      'question add',
      'question add',
      'question add',
      'question set-content',
      'question set-text',
    ]);
    // `$pres.q5` resolved through the relative suffix.
    expect(result.steps?.[7]?.changed[0]?.path).toBe('r1.t2.q5');

    const reopened = FileBackend.open({ file });
    const theme = reopened.pkg.rounds[0]?.themes[1];
    expect(theme?.name).toBe('Президенты мира');
    expect(theme?.questions).toHaveLength(5);
    const questionParam = theme?.questions[0]?.params.find(
      (param) => param.name === 'question' && param.kind === 'content',
    );
    const items = questionParam?.kind === 'content' ? questionParam.items : [];
    expect(items.find((item) => item.type === 'text')?.value).toBe(
      'Портрет первого президента США.',
    );
    expect(items[0]).toMatchObject({ type: 'image', isRef: true });
  });

  it('accepts MCP command names', async () => {
    const { file, directory } = workspace();
    const script = writeScript(directory, [
      { cmd: 'theme_add', args: { round: 'r1', name: 'MCP тема' }, as: 't' },
      {
        cmd: 'question_add',
        args: { theme: '$t', text: 'Вопрос?', answers: ['Ответ'] },
      },
    ]);

    const result = await run(file, script);
    expect(result.steps?.map((step) => step.cmd)).toEqual(['theme add', 'question add']);
    expect(FileBackend.open({ file }).pkg.rounds[0]?.themes[1]?.name).toBe('MCP тема');
  });

  it('resolves every mutating command by its MCP name before validation', async () => {
    const { file } = workspace();
    const forbidden = new Set(['apply', 'save', 'undo', 'redo', 'revert']);

    for (const definition of commandRegistry.list()) {
      if (!definition.mutates || forbidden.has(commandCliName(definition))) {
        continue;
      }
      let code: string | undefined;
      try {
        await runSteps(file, [{ cmd: commandMcpName(definition), args: {} }]);
      } catch (error) {
        if (!(error instanceof CommandError)) {
          throw error;
        }
        code = error.code;
      }
      expect(code, commandCliName(definition)).not.toBe('apply.unknownCommand');
    }
  });

  it('accepts inline steps with the same schema as a script file', async () => {
    const { file } = workspace();

    const result = await runSteps(file, [
      { cmd: 'theme add', args: { round: 'r1', name: 'Ступени' }, as: 't' },
      { cmd: 'question add', args: { theme: '$t', text: 'Вопрос?', answers: ['Ответ'] } },
    ]);

    expect(result.steps?.map((step) => step.cmd)).toEqual(['theme add', 'question add']);
    expect(result.steps?.[0]?.created).toMatchObject({ path: 'r1.t2' });
    expect(FileBackend.open({ file }).pkg.rounds[0]?.themes[1]?.name).toBe('Ступени');
  });

  it('accepts the --steps JSON text form used by the CLI', async () => {
    const { file } = workspace();
    const text = JSON.stringify([
      { cmd: 'theme_add', args: { round: 'r1', name: 'Из текста' }, as: 't' },
    ]);

    const result = await runSteps(file, text);
    expect(result.steps).toHaveLength(1);
    expect(FileBackend.open({ file }).pkg.rounds[0]?.themes[1]?.name).toBe('Из текста');
  });

  it('requires exactly one of steps and script, with a hint (INV-K3)', async () => {
    const { file, directory } = workspace();
    const script = writeScript(directory, [
      { cmd: 'theme add', args: { round: 'r1', name: 'Скрипт' } },
    ]);
    const initialThemes = FileBackend.open({ file }).pkg.rounds[0]?.themes.length;

    for (const params of [{}, bothParameters(script)]) {
      const error = await failureParams(file, params);
      expect(error.code).toBe('apply.arguments');
      expect(error.hint.length).toBeGreaterThan(0);
      expect(error.see).toBe('siqraft help apply');
    }

    expect(FileBackend.open({ file }).pkg.rounds[0]?.themes.length).toBe(initialThemes);
  });

  it('leaves the file unchanged when the fourth step fails and names the step', async () => {
    const { file, directory } = workspace();
    const before = readFileSync(file);
    const script = writeScript(directory, [
      { cmd: 'theme add', args: { round: 'r1', name: 'Тема' }, as: 't' },
      { cmd: 'question add', args: { theme: '$t', text: 'Один?', answers: ['1'] } },
      { cmd: 'question add', args: { theme: '$t', text: 'Два?', answers: ['2'] } },
      { cmd: 'question add', args: { theme: 'r9', text: 'Три?', answers: ['3'] } },
    ]);

    const error = await failure(file, script);
    expect(error.message).toContain('Step 4');
    expect(error.message).toContain('question add');
    expect(error.code).toBe('node.notFound');
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it('rejects an unknown $ref before touching the file', async () => {
    const { file, directory } = workspace();
    const before = readFileSync(file);
    const script = writeScript(directory, [
      { cmd: 'theme add', args: { round: 'r1', name: 'Тема' }, as: 't' },
      { cmd: 'question add', args: { theme: '$ghost', text: 'Вопрос?', answers: ['Ответ'] } },
    ]);

    const error = await failure(file, script);
    expect(error.code).toBe('apply.unknownRef');
    expect(error.message).toContain('Step 2');
    expect(error.message).toContain('$ghost');
    expect(error.hint).toContain('t');
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it('rejects save, undo, redo and revert with a hint', async () => {
    const { file, directory } = workspace();

    for (const cmd of ['save', 'undo', 'redo', 'revert']) {
      const script = writeScript(directory, [{ cmd, args: {} }], `${cmd}.json`);
      const error = await failure(file, script);
      expect(error.code).toBe('apply.forbidden');
      expect(error.message).toContain(cmd);
      expect(error.hint).toContain('mutating');
    }
  });

  it('rejects non-mutating and unknown commands', async () => {
    const { file, directory } = workspace();
    const readScript = writeScript(directory, [{ cmd: 'tree', args: {} }], 'read.json');
    const readError = await failure(file, readScript);
    expect(readError.code).toBe('apply.notMutable');
    expect(readError.hint).toContain('read commands');

    const unknownScript = writeScript(directory, [{ cmd: 'nope', args: {} }], 'unknown.json');
    const unknownError = await failure(file, unknownScript);
    expect(unknownError.code).toBe('apply.unknownCommand');
  });

  it('applies the whole script in memory on --dry-run', async () => {
    const { file, directory } = workspace();
    const before = readFileSync(file);
    const script = writeScript(directory, APPLY_EXAMPLE_SCRIPT);

    const result = await commandRegistry.run(APPLY!, FileBackend.open({ file, dryRun: true }), {
      script,
    });
    expect(result.kind).toBe('mutation');
    expect((result as Mutation).steps).toHaveLength(8);
    expect(readFileSync(file).equals(before)).toBe(true);
  });
});
