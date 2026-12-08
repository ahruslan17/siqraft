import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { FileBackend } from './backend.js';
import { commandCliName, type CommandDefinition } from './command.js';
import { CommandError } from './errors.js';
import { commandRegistry } from './registry.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/examples/example.siq', import.meta.url));

const directories: string[] = [];

function fixtureCopy(): string {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-errors-'));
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

function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault
  ) {
    return unwrap(schema.unwrap() as z.ZodTypeAny);
  }
  return schema;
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

function fieldKeys(definition: CommandDefinition<unknown>): string[] {
  if (!(definition.params instanceof z.ZodObject)) {
    return [];
  }
  return Object.keys(definition.params.shape);
}

function wrongValue(schema: z.ZodTypeAny | undefined): unknown {
  if (schema === undefined) {
    return { __wrong: true };
  }
  const inner = unwrap(schema);
  if (inner instanceof z.ZodNumber) {
    return 'not-a-number';
  }
  if (inner instanceof z.ZodBoolean) {
    return 'maybe';
  }
  if (inner instanceof z.ZodString) {
    return 12345;
  }
  if (inner instanceof z.ZodEnum) {
    return '__nope__';
  }
  if (inner instanceof z.ZodArray) {
    return '__nope__';
  }
  return { __wrong: true };
}

function assertHumanError(error: unknown): asserts error is CommandError {
  if (!(error instanceof CommandError)) {
    throw new Error(`expected CommandError, got ${String(error)}`);
  }
  const commandError = error;
  expect(commandError.code.length).toBeGreaterThan(0);
  expect(commandError.hint.length).toBeGreaterThan(0);
  expect(commandError.see.startsWith('siqraft ')).toBe(true);
  expect(commandError.message).not.toMatch(/Invalid input|expected .* received|Unrecognized key/u);
}

async function expectRejected(
  definition: CommandDefinition<unknown>,
  file: string,
  params: unknown,
  lang: 'ru' | 'en' = 'en',
): Promise<CommandError> {
  try {
    await commandRegistry.run(definition, FileBackend.open({ file }), params, { lang });
  } catch (error) {
    assertHumanError(error);
    return error;
  }
  throw new Error(`${commandCliName(definition)} accepted malformed params`);
}

describe('INV-K3: every command error has code, hint and see', () => {
  for (const definition of commandRegistry.list()) {
    const command = commandCliName(definition);

    it(`${command}: rejects an unknown parameter with a human message`, async () => {
      const file = fixtureCopy();
      await expectRejected(definition, file, { __unknown: true });
    });

    it(`${command}: rejects a missing or malformed field`, async () => {
      const file = fixtureCopy();
      const keys = fieldKeys(definition);
      if (keys.length === 0) {
        await expectRejected(definition, file, { __unknown: true });
        return;
      }

      let rejected = 0;
      for (const key of keys) {
        try {
          await expectRejected(definition, file, {
            [key]: wrongValue(fieldSchema(definition, key)),
          });
          rejected += 1;
        } catch {
          // The handler may accept this value; another field still exercises the schema.
        }
      }
      expect(rejected).toBeGreaterThan(0);
    });
  }

  it('turns the tree depth Zod error into a human sentence', async () => {
    const file = fixtureCopy();
    const tree = commandRegistry.get('tree')!;

    const range = await expectRejected(tree, file, { depth: 4 });
    expect(range.code).toBe('args.depth');
    expect(range.message).toContain('--depth');
    expect(range.message).toContain('between 1 and 3');

    const type = await expectRejected(tree, file, { depth: 'nope' });
    expect(type.message).toBe('`--depth` must be a number.');

    const russian = await expectRejected(tree, file, { depth: 'nope' }, 'ru');
    expect(russian.message).toContain('`--depth`');
    expect(russian.message).toContain('числом');
  });

  it('lists the nearest existing paths when a node is missing', async () => {
    const file = fixtureCopy();
    const show = commandRegistry.get('show')!;
    const error = await expectRejected(show, file, { ref: 'r9' });
    expect(error.code).toBe('node.notFound');
    expect(error.nearby.length).toBeGreaterThan(0);
    expect(error.hint).toContain('Nearest existing paths');
  });
});
