import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { createEmptyPackage } from '../model/package.js';
import type { Package, Theme } from '../model/types.js';
import { Doc } from './doc.js';
import { coreRegistry } from './registry.js';
import { createOpContext, createdNodeId } from './test-utils.js';
import type { OpCall, OpContext } from './types.js';

const questionSpec = fc.record({
  text: fc.string({ maxLength: 8 }),
  price: fc.nat({ max: 500 }),
  type: fc.constantFrom('', 'stake', 'secret'),
  answers: fc.array(fc.string({ maxLength: 6 }), { maxLength: 2 }),
});

const themeSpec = fc.record({
  name: fc.string({ maxLength: 8 }),
  questions: fc.array(questionSpec, { maxLength: 2 }),
});

const roundSpec = fc.record({
  name: fc.string({ maxLength: 8 }),
  type: fc.constantFrom('standart', 'final'),
  themes: fc.array(themeSpec, { maxLength: 2 }),
});

const packageSpec = fc.record({
  name: fc.string({ maxLength: 8 }),
  rounds: fc.array(roundSpec, { maxLength: 2 }),
});

const commandSpec = fc.record({
  kind: fc.constantFrom(
    'round.add',
    'round.remove',
    'round.move',
    'round.rename',
    'round.setType',
    'theme.add',
    'theme.remove',
    'theme.move',
    'theme.rename',
    'question.add',
    'question.remove',
    'question.move',
    'batch',
  ),
  a: fc.nat({ max: 10_000 }),
  b: fc.nat({ max: 10_000 }),
  c: fc.nat({ max: 10_000 }),
  text: fc.string({ maxLength: 8 }),
});

type PackageSpec = {
  readonly name: string;
  readonly rounds: ReadonlyArray<{
    readonly name: string;
    readonly type: string;
    readonly themes: ReadonlyArray<{
      readonly name: string;
      readonly questions: ReadonlyArray<{
        readonly text: string;
        readonly price: number;
        readonly type: string;
        readonly answers: readonly string[];
      }>;
    }>;
  }>;
};

type CommandSpec = {
  readonly kind: string;
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly text: string;
};

function buildPackage(spec: PackageSpec, ctx: OpContext): Package {
  let pkg = createEmptyPackage(ctx.newId, spec.name);

  for (const roundSpecValue of spec.rounds) {
    const roundResult = coreRegistry.apply(
      pkg,
      { op: 'round.add', params: { name: roundSpecValue.name } },
      ctx,
    );
    pkg = roundResult.pkg;
    const roundId = createdNodeId(roundResult);

    for (const themeSpecValue of roundSpecValue.themes) {
      const themeResult = coreRegistry.apply(
        pkg,
        { op: 'theme.add', params: { round: { id: roundId }, name: themeSpecValue.name } },
        ctx,
      );
      pkg = themeResult.pkg;
      const themeId = createdNodeId(themeResult);

      for (const questionSpecValue of themeSpecValue.questions) {
        pkg = coreRegistry.apply(
          pkg,
          {
            op: 'question.add',
            params: {
              theme: { id: themeId },
              price: questionSpecValue.price,
              type: questionSpecValue.type,
              text: questionSpecValue.text,
              answers: questionSpecValue.answers,
            },
          },
          ctx,
        ).pkg;
      }
    }
  }

  return pkg;
}

function pick<T>(items: readonly T[], index: number): T | undefined {
  return items.length === 0 ? undefined : items[index % items.length];
}

function buildCall(pkg: Package, command: CommandSpec): OpCall | undefined {
  const rounds = pkg.rounds;
  const round = pick(rounds, command.a);
  const theme = round === undefined ? undefined : pick(round.themes, command.b);
  const question = theme === undefined ? undefined : pick(theme.questions, command.c);

  switch (command.kind) {
    case 'round.add':
      return { op: 'round.add', params: { name: command.text } };
    case 'round.remove':
      return round === undefined
        ? undefined
        : { op: 'round.remove', params: { round: { id: round.id } } };
    case 'round.move':
      return round === undefined
        ? undefined
        : {
            op: 'round.move',
            params: { round: { id: round.id }, toIndex: command.b % rounds.length },
          };
    case 'round.rename':
      return round === undefined
        ? undefined
        : { op: 'round.rename', params: { round: { id: round.id }, name: command.text } };
    case 'round.setType':
      return round === undefined
        ? undefined
        : {
            op: 'round.setType',
            params: { round: { id: round.id }, type: command.a % 2 === 0 ? 'standart' : 'final' },
          };
    case 'theme.add':
      return round === undefined
        ? undefined
        : {
            op: 'theme.add',
            params: {
              round: { id: round.id },
              index: command.b % (round.themes.length + 1),
              name: command.text,
            },
          };
    case 'theme.remove':
      return theme === undefined
        ? undefined
        : { op: 'theme.remove', params: { theme: { id: theme.id } } };
    case 'theme.move': {
      if (theme === undefined) {
        return undefined;
      }
      const targetRound = pick(rounds, command.c);
      if (targetRound === undefined) {
        return undefined;
      }
      const same = targetRound.id === round?.id;
      const max = same ? targetRound.themes.length - 1 : targetRound.themes.length;
      return {
        op: 'theme.move',
        params: {
          theme: { id: theme.id },
          toRound: { id: targetRound.id },
          toIndex: max <= 0 ? 0 : command.b % (max + 1),
        },
      };
    }
    case 'theme.rename':
      return theme === undefined
        ? undefined
        : { op: 'theme.rename', params: { theme: { id: theme.id }, name: command.text } };
    case 'question.add':
      return theme === undefined
        ? undefined
        : {
            op: 'question.add',
            params: {
              theme: { id: theme.id },
              index: command.c % (theme.questions.length + 1),
              text: command.text,
              answers: [command.text],
            },
          };
    case 'question.remove':
      return question === undefined
        ? undefined
        : { op: 'question.remove', params: { question: { id: question.id } } };
    case 'question.move': {
      if (question === undefined) {
        return undefined;
      }
      const targetRound = pick(rounds, command.b);
      const targetTheme: Theme | undefined =
        targetRound === undefined ? undefined : pick(targetRound.themes, command.c);
      if (targetTheme === undefined) {
        return undefined;
      }
      const same = targetTheme.id === theme?.id;
      const max = same ? targetTheme.questions.length - 1 : targetTheme.questions.length;
      return {
        op: 'question.move',
        params: {
          question: { id: question.id },
          toTheme: { id: targetTheme.id },
          toIndex: max <= 0 ? 0 : command.a % (max + 1),
        },
      };
    }
    case 'batch': {
      const ops: OpCall[] = [{ op: 'round.add', params: { name: command.text } }];
      if (round !== undefined) {
        ops.push({ op: 'round.rename', params: { round: { id: round.id }, name: command.text } });
      }
      return { op: 'batch', params: { ops } };
    }
    default:
      return undefined;
  }
}

describe('ops properties (INV-M2, INV-M3)', () => {
  it('apply(inverse) restores the package and undo-all restores the initial package', () => {
    fc.assert(
      fc.property(packageSpec, fc.array(commandSpec, { maxLength: 15 }), (spec, commands) => {
        const ctx: OpContext = createOpContext();
        const initial = buildPackage(spec, ctx);
        const doc = new Doc(initial, coreRegistry, ctx);

        for (const command of commands) {
          const call = buildCall(doc.pkg, command);
          if (call === undefined) {
            continue;
          }

          const before = doc.pkg;
          const result = doc.apply(call, { author: 'user' });
          const restored = coreRegistry.apply(result.pkg, result.inverse, ctx).pkg;
          expect(restored).toEqual(before);
        }

        while (doc.entries().length > 0) {
          expect(doc.undo()).toBeDefined();
        }
        expect(doc.pkg).toEqual(initial);
      }),
      { numRuns: 60 },
    );
  });

  it('first undo after each group keeps the previous state', () => {
    fc.assert(
      fc.property(packageSpec, fc.array(commandSpec, { maxLength: 10 }), (spec, commands) => {
        const ctx = createOpContext();
        const initial = buildPackage(spec, ctx);
        const doc = new Doc(initial, coreRegistry, ctx);

        for (const command of commands) {
          const call = buildCall(doc.pkg, command);
          if (call === undefined) {
            continue;
          }
          const before = doc.pkg;
          doc.apply(call, { author: 'user' });
          const after = doc.pkg;
          doc.undo();
          expect(doc.pkg).toEqual(before);
          doc.redo();
          expect(doc.pkg).toEqual(after);
        }
      }),
      { numRuns: 30 },
    );
  });
});
