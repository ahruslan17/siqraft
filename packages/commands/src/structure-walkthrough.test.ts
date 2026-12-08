import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { FileBackend } from './backend.js';
import type { CommandResult } from './command.js';
import { createPackage } from './package-file.js';
import { commandRegistry } from './registry.js';

const directories: string[] = [];

afterEach(() => {
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory !== undefined) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

type Mutation = Extract<CommandResult, { kind: 'mutation' }>;
type Issues = Extract<CommandResult, { kind: 'issues' }>;

function createdPath(result: Mutation): string | undefined {
  const created = result.created;
  return created === undefined || 'category' in created ? undefined : created.path;
}

/**
 * The R-CLI walkthrough from docs/tickets/K02.md. Each step opens the file
 * through a fresh backend, so a missing write would fail the next step.
 */
describe('CLI walkthrough: build a package with structure commands', () => {
  it('writes every step without --force and validates cleanly', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'siqraft-walkthrough-'));
    directories.push(directory);
    const file = join(directory, 'walkthrough.siq');

    createPackage(file, 'walkthrough', { force: false });
    const bytes: Buffer[] = [readFileSync(file)];

    const mutate = async (id: string, params: unknown): Promise<Mutation> => {
      const definition = commandRegistry.get(id);
      expect(definition, id).toBeDefined();
      const result = await commandRegistry.run(definition!, FileBackend.open({ file }), params);
      expect(result.kind).toBe('mutation');
      bytes.push(readFileSync(file));
      return result as Mutation;
    };

    const roundAdd = await mutate('round add', { name: 'Раунд 1' });
    expect(createdPath(roundAdd)).toBe('r1');

    const themeAdd = await mutate('theme add', { round: 'r1', name: 'Тема 1' });
    expect(createdPath(themeAdd)).toBe('r1.t1');

    const types = ['simple', 'stake', 'stake-all', 'secret', 'for-all'] as const;
    for (const [index, type] of types.entries()) {
      const added = await mutate('question add', {
        theme: 'r1.t1',
        type,
        price: (index + 1) * 100,
        text: `Вопрос ${String(index + 1)}?`,
        answers: [`Ответ ${String(index + 1)}`],
        wrong: [`Неверно ${String(index + 1)}`],
      });
      expect(createdPath(added)).toBe(`r1.t1.q${String(index + 1)}`);
    }

    const final = await mutate('round add', { name: 'Финал', final: true });
    expect(createdPath(final)).toBe('r2');

    await mutate('theme rename', { ref: 'r1.t1', name: 'Тема 1 (переименована)' });
    const moved = await mutate('question move', { ref: 'r1.t1.q1', at: 2 });
    expect(moved.changed.map((ref) => ref.path)).toContain('r1.t1.q2');
    await mutate('question remove', { ref: 'r1.t1.q5' });

    // Every step must have changed the file on disk.
    for (let index = 1; index < bytes.length; index += 1) {
      expect(bytes[index]?.equals(bytes[index - 1] ?? Buffer.alloc(0))).toBe(false);
    }

    const validateDefinition = commandRegistry.get('validate');
    const validation = (await commandRegistry.run(
      validateDefinition!,
      FileBackend.open({ file }),
      {},
    )) as Issues;
    expect(validation.kind).toBe('issues');
    expect(validation.issues.filter((issue) => issue.severity === 'error')).toEqual([]);

    const saved = FileBackend.open({ file }).pkg;
    expect(saved.rounds.map((round) => round.name)).toEqual(['Раунд 1', 'Финал']);
    expect(saved.rounds[0]?.themes[0]?.name).toBe('Тема 1 (переименована)');
    expect(saved.rounds[0]?.themes[0]?.questions).toHaveLength(4);
    expect(saved.rounds[1]?.type).toBe('final');
  });
});
