import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { FileBackend } from './backend.js';
import type { CommandCli, CommandDefinition } from './command.js';
import { commandCliName } from './command.js';
import { CommandError } from './errors.js';
import { commandRegistry } from './registry.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const FIXTURE = join(ROOT, 'fixtures/examples/example.siq');

/** Global flags an example may carry; the runner ignores them. */
const GLOBAL_FLAGS: ReadonlySet<string> = new Set([
  '--file',
  '--json',
  '--lang',
  '--compact',
  '--quiet',
  '--dry-run',
  '--strict',
  '--debug',
]);

const VALUE_GLOBALS: ReadonlySet<string> = new Set(['--file', '--lang']);

const directories: string[] = [];

function fixtureCopy(): string {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-examples-'));
  directories.push(directory);
  const file = join(directory, 'example.siq');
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

/** Splits an example command line into tokens, honouring single and double quotes. */
function tokenize(cli: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | undefined;

  for (const char of cli) {
    if (quote !== undefined) {
      if (char === quote) {
        quote = undefined;
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (/\s/u.test(char)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += char;
  }
  if (current !== '') {
    tokens.push(current);
  }
  return tokens;
}

function unwrapSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault
  ) {
    return unwrapSchema(schema.unwrap() as z.ZodTypeAny);
  }
  return schema;
}

function coerce(schema: z.ZodTypeAny, value: string): unknown {
  const inner = unwrapSchema(schema);
  if (inner instanceof z.ZodNumber) {
    return Number(value);
  }
  if (inner instanceof z.ZodBoolean) {
    return value === 'true' || value === '1';
  }
  return value;
}

function fieldSchema(
  definition: CommandDefinition<unknown>,
  key: string,
): z.ZodTypeAny | undefined {
  if (!(definition.params instanceof z.ZodObject)) {
    return undefined;
  }
  return (definition.params.shape as Record<string, z.ZodTypeAny>)[key];
}

function longFlag(flags: string): string {
  return flags.trim().split(/[\s<[]/u)[0] ?? flags.trim();
}

function takesValue(flags: string): boolean {
  return flags.includes('<');
}

/** Builds command params from an example CLI string using the definition metadata. */
function paramsFromExample(
  definition: CommandDefinition<unknown>,
  cli: string,
): Record<string, unknown> {
  const tokens = tokenize(cli);
  expect(tokens[0]).toBe('siqraft');

  let index = 1;
  for (const part of definition.name) {
    expect(tokens[index]).toBe(part);
    index += 1;
  }

  const cliMeta: CommandCli = definition.cli ?? {};
  const positionals = cliMeta.positionals ?? [];
  const options = cliMeta.options ?? [];
  const params: Record<string, unknown> = {};
  let position = 0;

  while (index < tokens.length) {
    const token = tokens[index]!;
    if (token.startsWith('--')) {
      const option = options.find((candidate) => longFlag(candidate.flags) === token);
      if (option !== undefined) {
        if (option.ordered === true) {
          const value = tokens[index + 1];
          expect(value, `${token} value`).toBeDefined();
          index += 2;
          const entries = Array.isArray(params[option.key])
            ? (params[option.key] as { flag: string; value: string }[])
            : [];
          entries.push({ flag: token, value: value! });
          params[option.key] = entries;
          continue;
        }
        const schema = fieldSchema(definition, option.key);
        expect(schema, `${definition.name.join(' ')} ${option.key}`).toBeDefined();
        if (!takesValue(option.flags)) {
          params[option.key] = true;
          index += 1;
          continue;
        }
        const value = tokens[index + 1];
        expect(value, `${token} value`).toBeDefined();
        index += 2;
        const inner = unwrapSchema(schema!);
        if (inner instanceof z.ZodArray) {
          const items = Array.isArray(params[option.key]) ? (params[option.key] as unknown[]) : [];
          items.push(coerce(inner.element as z.ZodTypeAny, value!));
          params[option.key] = items;
        } else {
          params[option.key] = coerce(schema!, value!);
        }
        continue;
      }

      if (GLOBAL_FLAGS.has(token)) {
        index += VALUE_GLOBALS.has(token) ? 2 : 1;
        continue;
      }
      throw new Error(`Unknown flag in example: ${token}`);
    }

    const positional = positionals[position];
    expect(positional, `unexpected positional ${token}`).toBeDefined();
    const schema = fieldSchema(definition, positional!.key);
    expect(schema, positional!.key).toBeDefined();
    params[positional!.key] = coerce(schema!, token);
    position += 1;
    index += 1;
  }

  return params;
}

/** Example paths stay readable in help; the runner resolves them from the repo root. */
function absolutize(cli: string): string {
  return cli.replaceAll('fixtures/examples/', join(ROOT, 'fixtures/examples') + '/');
}

describe('INV-K4: every command example runs on the examples fixture', () => {
  for (const definition of commandRegistry.list()) {
    const command = commandCliName(definition);

    it(`${command}: has at least one example`, () => {
      expect(definition.examples.length).toBeGreaterThan(0);
    });

    for (const example of definition.examples) {
      it(`${command}: ${example.cli}`, async () => {
        const file = fixtureCopy();
        const params = paramsFromExample(definition, absolutize(example.cli));

        if (example.expectError !== undefined) {
          try {
            await commandRegistry.run(definition, FileBackend.open({ file }), params, {
              lang: 'en',
            });
            expect.fail('the example was expected to fail');
          } catch (error) {
            expect(error).toBeInstanceOf(CommandError);
            const commandError = error as CommandError;
            expect(commandError.code).toBe(example.expectError);
            expect(commandError.hint.length).toBeGreaterThan(0);
            expect(commandError.see.length).toBeGreaterThan(0);
          }
          return;
        }

        const result = await commandRegistry.run(definition, FileBackend.open({ file }), params, {
          lang: 'en',
        });

        if (command === 'media get') {
          expect(result.kind).toBe('text');
          if (result.kind === 'text') {
            expect(result.bytes?.byteLength).toBeGreaterThan(0);
          }
          return;
        }

        expect(result).toBeDefined();
        if (result.kind === 'mutation') {
          expect(Array.isArray(result.changed)).toBe(true);
        }
      });
    }
  }

  it('covers the whole registry', () => {
    const commands = commandRegistry.list().map(commandCliName);
    expect(commands).toHaveLength(46);
  });
});
