import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CREDIT_BLOCK_EN, readPackage } from '@siqraft/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const CLI = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));

// Three cold CLI starts per test; Windows runners are slow.
const COLD_START_TIMEOUT_MS = 20_000;

interface RunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface ErrorBody {
  readonly ok: false;
  readonly error: { readonly code: string; readonly message: string };
}

interface RunOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
}

/**
 * Locale variables never leak from the runner: every test states its own value
 * or inherits the neutral default. Empty strings stay empty on purpose.
 */
function testEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of ['LC_ALL', 'LC_MESSAGES', 'LANG', 'SIQRAFT_LANG']) {
    delete env[key];
  }
  env['LANG'] = 'C.UTF-8';
  return { ...env, ...overrides };
}

function run(args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      {
        cwd: options.cwd,
        env: testEnv(options.env),
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        resolve({
          code: error === null ? 0 : typeof error.code === 'number' ? error.code : 1,
          stdout,
          stderr,
        });
      },
    );
  });
}

function parseJson<T>(result: RunResult): T {
  return JSON.parse(result.stdout) as T;
}

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'siqraft-cli-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('siqraft CLI', () => {
  it('prints the version and help', async () => {
    const version = await run(['--version']);
    expect(version.code).toBe(0);
    expect(version.stdout.trim()).toBe('0.2.8');

    const help = await run(['--help']);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('new');
    expect(help.stdout).toContain('info');
    expect(help.stdout).toContain('validate');
    expect(help.stdout).toContain('Start with: `siqraft guide`');
    expect(help.stdout).toContain('# Document');
    expect(help.stdout).toContain('# Structure');

    const noArgs = await run([]);
    expect(noArgs.code).toBe(2);
    expect(noArgs.stdout).toContain('Usage: siqraft');
  });

  it('describes --json like the global option on legacy commands', async () => {
    for (const command of ['op', 'new']) {
      const help = await run([command, '--help']);
      expect(help.code).toBe(0);
      expect(help.stdout).toContain('machine-readable output (stable schema)');
      expect(help.stdout).not.toContain('raw query result');
    }
  });

  it('shows typed, grouped command help in both languages', async () => {
    const en = await run(['help', 'question', 'set-type', '--lang', 'en']);
    expect(en.code).toBe(0);
    expect(en.stdout).toContain('Usage: siqraft question set-type <ref> <type> [options]');
    expect(en.stdout).toContain('--stake-visibility <mode>');
    expect(en.stdout).toContain('visible|hidden');
    expect(en.stdout).toContain('Examples:');

    const ru = await run(['help', 'question', 'set-type', '--lang', 'ru']);
    expect(ru.code).toBe(0);
    expect(ru.stdout).toContain('Использование: siqraft question set-type');
    expect(ru.stdout).toContain('Аргументы:');
    expect(ru.stdout).toContain('Примеры:');
  });

  it('prints compact JSON and stays silent for --quiet mutations', async () => {
    const compact = await run(['info', FIXTURE, '--json', '--compact']);
    expect(compact.code).toBe(0);
    expect(compact.stdout.trim().split('\n')).toHaveLength(1);
    expect(parseJson<{ name: string }>(compact).name).toBe('test');

    const quiet = await run([
      'round',
      'add',
      'Тихий раунд',
      '--file',
      FIXTURE,
      '--dry-run',
      '--quiet',
    ]);
    expect(quiet.code).toBe(0);
    expect(quiet.stdout).toBe('');

    const fromEnv = await run(['info', FIXTURE], { env: { SIQRAFT_LANG: 'ru' } });
    expect(fromEnv.stdout).toContain('Пакет:');
  });

  it('offers the mcp command and reports a missing package', async () => {
    const help = await run(['--help']);
    expect(help.stdout).toContain('mcp');

    const mcpHelp = await run(['mcp', '--help']);
    expect(mcpHelp.stdout).toContain('--file');
    expect(mcpHelp.stdout).toContain('--create');

    const missing = await run(['mcp', '--file', join(dir, 'absent.siq')]);
    expect(missing.code).toBe(3);
    expect(missing.stderr).toContain('ENOENT');
  });

  it('shows package info in both modes', async () => {
    const human = await run(['info', FIXTURE]);
    expect(human.code).toBe(0);
    expect(human.stderr).toBe('');
    expect(human.stdout).toContain('Package: test');

    const json = await run(['info', FIXTURE, '--json']);
    expect(json.code).toBe(0);
    expect(json.stderr).toBe('');
    expect(parseJson(json)).toMatchSnapshot('info-json');

    const repeated = await run(['info', FIXTURE, '--json']);
    expect(repeated.stdout).toBe(json.stdout);
  });

  it('prints the tree and honours --depth', async () => {
    const human = await run(['tree', FIXTURE]);
    expect(human.code).toBe(0);
    expect(human.stdout).toMatchSnapshot('tree-human');
    expect(human.stdout).toContain('[video]');

    const depthThree = await run(['tree', FIXTURE, '--json']);
    expect(depthThree.code).toBe(0);
    expect(parseJson(depthThree)).toMatchSnapshot('tree-json-depth3');

    const depthOne = await run(['tree', FIXTURE, '--depth', '1', '--json']);
    expect(depthOne.code).toBe(0);
    expect(parseJson(depthOne)).toMatchSnapshot('tree-json-depth1');

    const invalid = await run(['tree', FIXTURE, '--depth', '4', '--json']);
    expect(invalid.code).toBe(2);
    expect(parseJson<ErrorBody>(invalid).error.code).toBe('args.depth');
  });

  it('shows one node by path', async () => {
    const human = await run(['show', FIXTURE, 'r1.t1.q1']);
    expect(human.code).toBe(0);
    expect(human.stdout).toContain('Question r1.t1.q1');

    const json = await run(['show', FIXTURE, 'r1.t1.q1', '--json']);
    expect(json.code).toBe(0);
    expect(parseJson(json)).toMatchSnapshot('show-json');

    const missing = await run(['show', FIXTURE, 'r9', '--json']);
    expect(missing.code).toBe(2);
    expect(parseJson<ErrorBody>(missing).error.code).toBe('node.notFound');
  });

  it('searches package text', async () => {
    const human = await run(['search', FIXTURE, 'answer']);
    expect(human.code).toBe(0);
    expect(human.stdout).toContain('r1.t1.q1 [answer]');

    const json = await run(['search', FIXTURE, 'answer', '--json']);
    expect(json.code).toBe(0);
    expect(parseJson(json)).toMatchSnapshot('search-json');
  });

  it('lists media', async () => {
    const human = await run(['media', FIXTURE]);
    expect(human.code).toBe(0);
    expect(human.stdout).toContain('Images/');

    const json = await run(['media', FIXTURE, '--json']);
    expect(json.code).toBe(0);
    expect(parseJson(json)).toMatchSnapshot('media-json');
  });

  it('prints statistics', async () => {
    const human = await run(['stats', FIXTURE]);
    expect(human.code).toBe(0);
    expect(human.stdout).toContain('Prices by round:');

    const json = await run(['stats', FIXTURE, '--json']);
    expect(json.code).toBe(0);
    expect(parseJson(json)).toMatchSnapshot('stats-json');
  });

  // Each case spawns the CLI a few times; keeping them as separate tests keeps
  // every test well below the default 5 s timeout instead of accumulating
  // dozens of cold starts in a single test.
  it('validates with localized issues', async () => {
    const json = await run(['validate', FIXTURE, '--json']);
    expect(json.code).toBe(0);
    expect(parseJson(json)).toMatchSnapshot('validate-json');

    const ru = await run(['validate', FIXTURE, '--lang', 'ru']);
    expect(ru.code).toBe(0);
    expect(ru.stdout).toMatchSnapshot('validate-human-ru');

    const en = await run(['validate', FIXTURE, '--lang', 'en']);
    expect(en.code).toBe(0);
    expect(en.stdout).toContain('warning:');
  });

  it('derives the language from LANG and rejects unsupported --lang', async () => {
    const fromRuLang = await run(['validate', FIXTURE], { env: { LANG: 'ru_RU.UTF-8' } });
    expect(fromRuLang.stdout).toContain('предупреждение');

    const fromOtherLang = await run(['validate', FIXTURE], { env: { LANG: 'C.UTF-8' } });
    expect(fromOtherLang.stdout).toContain('warning:');

    const badLang = await run(['validate', FIXTURE, '--lang', 'de', '--json']);
    expect(badLang.code).toBe(2);
    expect(parseJson<ErrorBody>(badLang).error.code).toBe('args.lang');
  });

  it('follows the POSIX locale order and treats empty variables as unset', async () => {
    // LC_ALL wins over LC_MESSAGES and LANG.
    const lcAllWins = await run(['validate', FIXTURE], {
      env: { LC_ALL: 'en_US.UTF-8', LC_MESSAGES: 'ru_RU.UTF-8', LANG: 'ru_RU.UTF-8' },
    });
    expect(lcAllWins.stdout).toContain('warning:');

    // Empty LC_ALL falls through to LC_MESSAGES.
    const emptyLcAll = await run(['validate', FIXTURE], {
      env: { LC_ALL: '', LC_MESSAGES: 'ru_RU.UTF-8', LANG: 'en_US.UTF-8' },
    });
    expect(emptyLcAll.stdout).toContain('предупреждение');

    // Empty LC_ALL and LC_MESSAGES fall through to LANG.
    const emptyBoth = await run(['validate', FIXTURE], {
      env: { LC_ALL: '', LC_MESSAGES: '', LANG: 'ru_RU.UTF-8' },
    });
    expect(emptyBoth.stdout).toContain('предупреждение');

    // An empty SIQRAFT_LANG is unset too and does not block the locale.
    const emptySiqraft = await run(['validate', FIXTURE], {
      env: { SIQRAFT_LANG: '', LANG: 'ru_RU.UTF-8' },
    });
    expect(emptySiqraft.stdout).toContain('предупреждение');

    // The first non-empty locale may be unsupported: English, not a later value.
    const unsupported = await run(['validate', FIXTURE], {
      env: { LC_ALL: 'cs_CZ.UTF-8', LC_MESSAGES: 'ru_RU.UTF-8', LANG: 'ru_RU.UTF-8' },
    });
    expect(unsupported.stdout).toContain('warning:');
  });

  it('creates packages with new and reads them back', async () => {
    const created = await run(['new', 'created.siq', '--json'], { cwd: dir });
    expect(created.code).toBe(0);
    expect(parseJson(created)).toEqual({
      ok: true,
      path: join(dir, 'created.siq'),
      name: 'created',
    });

    const info = await run(['info', 'created.siq', '--json'], { cwd: dir });
    expect(info.code).toBe(0);
    expect(parseJson<{ name: string; version: number }>(info)).toMatchObject({
      name: 'created',
      version: 5,
    });

    const tree = await run(['tree', 'created.siq', '--json'], { cwd: dir });
    expect(tree.code).toBe(0);
    expect(parseJson<{ title: string; children: unknown[] }>(tree)).toMatchObject({
      title: 'created',
      children: [],
    });

    const validate = await run(['validate', 'created.siq', '--json'], { cwd: dir });
    expect(validate.code).toBe(1);
    expect(parseJson<Array<{ code: string; severity: string }>>(validate)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'package.noPlayableQuestions', severity: 'error' }),
      ]),
    );
  });

  it('writes the credit block into a package created by new', async () => {
    const created = await run(['new', 'credit.siq', '--json'], { cwd: dir });
    expect(created.code).toBe(0);

    const pkg = readPackage(readFileSync(join(dir, 'credit.siq'))).package;
    expect(pkg.info.comments).toBe(CREDIT_BLOCK_EN);
  });

  it('names packages and refuses to overwrite without --force', async () => {
    const human = await run(['new', 'named.siq', '--name', 'Пакет'], { cwd: dir });
    expect(human.code).toBe(0);
    expect(human.stdout).toContain('Created package');

    const existing = await run(['new', 'named.siq', '--json'], { cwd: dir });
    expect(existing.code).toBe(2);
    expect(parseJson<ErrorBody>(existing).error.code).toBe('output.exists');

    const forced = await run(['new', 'named.siq', '--force', '--json'], { cwd: dir });
    expect(forced.code).toBe(0);
    expect(parseJson<{ ok: boolean; name: string }>(forced)).toMatchObject({
      ok: true,
      name: 'named',
    });
  });

  const readCommands: ReadonlyArray<{ readonly name: string; readonly args: readonly string[] }> = [
    { name: 'info', args: [] },
    { name: 'tree', args: ['--depth', '1'] },
    { name: 'show', args: ['pkg'] },
    { name: 'search', args: ['anything'] },
    { name: 'media', args: [] },
    { name: 'stats', args: [] },
  ];

  for (const command of readCommands) {
    it(
      `runs ${command.name} on a package created by new`,
      async () => {
        const file = `${command.name}-created.siq`;
        const created = await run(['new', file, '--json'], { cwd: dir });
        expect(created.code).toBe(0);

        const human = await run([command.name, file, ...command.args], { cwd: dir });
        expect(human.code, command.name).toBe(0);
        const json = await run([command.name, file, ...command.args, '--json'], { cwd: dir });
        expect(json.code, `${command.name} --json`).toBe(0);
      },
      COLD_START_TIMEOUT_MS,
    );
  }

  for (const lang of ['ru', 'en']) {
    it(
      `validates a package created by new with --lang ${lang}`,
      async () => {
        const file = `validate-${lang}.siq`;
        const created = await run(['new', file, '--json'], { cwd: dir });
        expect(created.code).toBe(0);

        const validate = await run(['validate', file, '--lang', lang], { cwd: dir });
        expect(validate.code, `validate --lang ${lang}`).toBe(1);
        const validateJson = await run(['validate', file, '--json'], { cwd: dir });
        expect(validateJson.code).toBe(1);
      },
      COLD_START_TIMEOUT_MS,
    );
  }

  it('uses exit code 3 for read errors', async () => {
    const missing = await run(['info', join(dir, 'missing.siq'), '--json']);
    expect(missing.code).toBe(3);
    expect(parseJson<ErrorBody>(missing).error.code).toBe('io.ENOENT');

    const brokenPath = join(dir, 'broken.siq');
    await writeFile(brokenPath, 'not a zip');
    const broken = await run(['validate', brokenPath, '--json']);
    expect(broken.code).toBe(3);
    expect(parseJson<ErrorBody>(broken).error.code).toBe('siq.notZip');
  });

  it('uses exit code 2 for invalid arguments', async () => {
    const unknown = await run(['info', FIXTURE, '--bogus', '--json']);
    expect(unknown.code).toBe(2);
    expect(parseJson<ErrorBody>(unknown).error.code).toBe('args.commander.unknownOption');

    const missingArgument = await run(['info', '--json']);
    expect(missingArgument.code).toBe(2);
    expect(parseJson<ErrorBody>(missingArgument).error.code).toBe('args.commander.missingArgument');
  });

  it('prints a stack trace only with --debug', async () => {
    const plain = await run(['info', join(dir, 'missing.siq')]);
    expect(plain.code).toBe(3);
    expect(plain.stderr).not.toContain('\n    at ');

    const debug = await run(['info', join(dir, 'missing.siq'), '--debug']);
    expect(debug.code).toBe(3);
    expect(debug.stderr).toContain('\n    at ');
  });
});
