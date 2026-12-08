import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  commandRegistry,
  createCommandRegistry,
  defineCommand,
  FileBackend,
  toAnyCommand,
  type CommandRegistry,
} from '@siqraft/commands';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { runCli } from './cli.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));

const demoCommand = defineCommand({
  name: ['demo', 'do'],
  summary: 'Demo command used to test the generic registry builder.',
  params: z.strictObject({
    name: z.string().min(1),
    count: z.number().int().optional(),
    tags: z.array(z.string()).optional(),
    parts: z.array(z.strictObject({ flag: z.string(), value: z.string() })).optional(),
  }),
  examples: [{ cli: 'siqraft demo do x', description: 'Demo.' }],
  mutates: false,
  cli: {
    positionals: [{ key: 'name', description: 'demo name', required: true }],
    options: [
      { key: 'count', flags: '--count <n>', description: 'a number' },
      { key: 'tags', flags: '--tag <value>', description: 'repeatable tag', repeatable: true },
      { key: 'parts', flags: '--part-a <value>', description: 'ordered a', ordered: true },
      { key: 'parts', flags: '--part-b <value>', description: 'ordered b', ordered: true },
    ],
  },
  run(_backend, params) {
    return { kind: 'read', data: params };
  },
});

const demoRegistry = createCommandRegistry([toAnyCommand(demoCommand)]);

const directories: string[] = [];

function workspace(): string {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-cli-order-'));
  directories.push(directory);
  const file = join(directory, 'pack.siq');
  copyFileSync(FIXTURE, file);
  return file;
}

interface Captured {
  readonly code: number;
  readonly stdout: string;
}

async function run(
  argv: readonly string[],
  registry: CommandRegistry = demoRegistry,
): Promise<Captured> {
  const chunks: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  process.exitCode = 0;
  try {
    const code = await runCli(['node', 'siqraft', ...argv], registry);
    return { code, stdout: chunks.join('') };
  } finally {
    spy.mockRestore();
  }
}

afterEach(() => {
  process.exitCode = 0;
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory !== undefined) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

describe('generic registry CLI builder', () => {
  it('exposes a registry-only noun/verb command with coerced and repeated flags', async () => {
    const result = await run([
      'demo',
      'do',
      'alpha',
      '--count',
      '3',
      '--tag',
      'x',
      '--tag',
      'y',
      '--file',
      FIXTURE,
      '--json',
    ]);

    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      name: 'alpha',
      count: 3,
      tags: ['x', 'y'],
    });
  });

  it('reports an invalid flag type with code, hint and see', async () => {
    const result = await run([
      'demo',
      'do',
      'alpha',
      '--count',
      'nope',
      '--file',
      FIXTURE,
      '--json',
    ]);

    expect(result.code).toBe(2);
    const body = JSON.parse(result.stdout) as {
      error: { code: string; hint: string; see: string };
    };
    expect(body.error.code).toBe('args.count');
    expect(body.error.hint).toContain('siqraft help demo do');
    expect(body.error.see).toBe('siqraft help demo do');
  });

  it('collects ordered flags into one argv-ordered array', async () => {
    const result = await run([
      'demo',
      'do',
      'alpha',
      '--part-b',
      'x',
      '--part-a',
      'y',
      '--part-b',
      'z',
      '--file',
      FIXTURE,
      '--json',
    ]);

    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      name: 'alpha',
      parts: [
        { flag: '--part-b', value: 'x' },
        { flag: '--part-a', value: 'y' },
        { flag: '--part-b', value: 'z' },
      ],
    });
  });

  it('omits ids in CLI file mode and rejects #id references', async () => {
    const file = workspace();

    const duplicated = await run(
      ['question', 'duplicate', 'r1.t1.q1', '--file', file, '--json'],
      commandRegistry,
    );
    expect(duplicated.code).toBe(0);
    const body = JSON.parse(duplicated.stdout) as {
      readonly changed: readonly { readonly id?: string; readonly path: string }[];
      readonly created: { readonly id?: string; readonly path: string };
    };
    expect(body.changed).toEqual([{ path: 'r1.t1.q3' }]);
    expect(body.created).toEqual({ path: 'r1.t1.q3' });

    const byId = await run(['show', '#n41', '--file', file, '--json'], commandRegistry);
    expect(byId.code).toBe(2);
    const error = JSON.parse(byId.stdout) as {
      readonly error: { readonly code: string; readonly hint: string };
    };
    expect(error.error.code).toBe('ref.idSessionOnly');
    expect(error.error.hint).toContain('r1.t2.q3');
  });

  it('keeps mixed question content flags in argv order', async () => {
    const file = workspace();
    const result = await run(
      [
        'question',
        'set-content',
        'r1.t1.q1',
        '--text',
        'Первый',
        '--image',
        'https://example.com/pic.png',
        '--text',
        'Второй',
        '--file',
        file,
        '--json',
      ],
      commandRegistry,
    );

    expect(result.code).toBe(0);
    const param = FileBackend.open({ file }).pkg.rounds[0]?.themes[0]?.questions[0]?.params.find(
      (candidate) => candidate.name === 'question',
    );
    expect(param).toMatchObject({
      kind: 'content',
      items: [
        expect.objectContaining({ type: 'text', value: 'Первый' }),
        expect.objectContaining({ type: 'image', value: 'https://example.com/pic.png' }),
        expect.objectContaining({ type: 'text', value: 'Второй' }),
      ],
    });
  });

  it('prints apply steps with the created path of each step', async () => {
    const file = workspace();
    const script = file.replace(/pack\.siq$/u, 'script.json');
    writeFileSync(
      script,
      JSON.stringify([
        { cmd: 'theme add', args: { round: 'r1', name: 'Тема' }, as: 't' },
        { cmd: 'question add', args: { theme: '$t', text: 'Вопрос?', answers: ['Ответ'] } },
      ]),
      'utf8',
    );

    const json = await run(['apply', script, '--file', file, '--json'], commandRegistry);
    expect(json.code).toBe(0);
    const body = JSON.parse(json.stdout) as {
      readonly steps: readonly {
        readonly cmd: string;
        readonly created?: { readonly path: string };
      }[];
    };
    expect(body.steps.map((step) => step.cmd)).toEqual(['theme add', 'question add']);
    expect(body.steps.map((step) => step.created?.path)).toEqual(['r1.t2', 'r1.t2.q1']);

    const humanFile = workspace();
    const humanScript = humanFile.replace(/pack\.siq$/u, 'script.json');
    writeFileSync(humanScript, readFileSync(script), 'utf8');
    const human = await run(['apply', humanScript, '--file', humanFile], commandRegistry);
    expect(human.code).toBe(0);
    expect(human.stdout).toContain('1. theme add → r1.t2');
    expect(human.stdout).toContain('2. question add → r1.t2.q1');

    const inlineFile = workspace();
    const inlineSteps = JSON.stringify([
      { cmd: 'theme add', args: { round: 'r1', name: 'Встроенная' }, as: 't' },
    ]);
    const inline = await run(
      ['apply', '--steps', inlineSteps, '--file', inlineFile, '--json'],
      commandRegistry,
    );
    expect(inline.code).toBe(0);
    const inlineBody = JSON.parse(inline.stdout) as {
      readonly steps: readonly { readonly created?: { readonly path: string } }[];
    };
    expect(inlineBody.steps.map((step) => step.created?.path)).toEqual(['r1.t2']);
    expect(FileBackend.open({ file: inlineFile }).pkg.rounds[0]?.themes[1]?.name).toBe(
      'Встроенная',
    );
  });
});
