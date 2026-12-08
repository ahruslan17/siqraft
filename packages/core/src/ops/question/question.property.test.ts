import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { createTestPackage } from '../../model/test-fixtures.js';
import { QUESTION_TYPES } from '../../model/types.js';
import type { Package, Question } from '../../model/types.js';
import { Doc } from '../doc.js';
import { coreRegistry } from '../registry.js';
import { createOpContext } from '../test-utils.js';
import type { OpCall } from '../types.js';

const OP_KINDS = [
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
  'question.duplicate',
] as const;

const commandSpec = fc.record({
  kind: fc.constantFrom(...OP_KINDS),
  q: fc.nat({ max: 10_000 }),
  a: fc.nat({ max: 10_000 }),
  b: fc.nat({ max: 10_000 }),
  text: fc.string({ maxLength: 8 }),
});

type CommandSpec = {
  readonly kind: string;
  readonly q: number;
  readonly a: number;
  readonly b: number;
  readonly text: string;
};

const SELECTION_MODES = ['any', 'highest', 'allPossible', 'exceptCurrent'] as const;
const ANSWER_TYPES = ['text', 'number', 'point', 'select'] as const;

interface QuestionEntry {
  readonly question: Question;
  readonly theme: { readonly id: string };
  readonly round: { readonly id: string };
}

function allQuestions(pkg: Package): QuestionEntry[] {
  const entries: QuestionEntry[] = [];
  for (const round of pkg.rounds) {
    for (const theme of round.themes) {
      for (const question of theme.questions) {
        entries.push({ question, theme, round });
      }
    }
  }
  return entries;
}

function pick<T>(items: readonly T[], index: number): T | undefined {
  return items.length === 0 ? undefined : items[index % items.length];
}

function typeParamsCall(question: Question, command: CommandSpec): OpCall | undefined {
  const questionRef = { id: question.id };

  switch (question.type) {
    case 'secret':
    case 'secretPublicPrice':
    case 'secretNoQuestion': {
      const params: Record<string, unknown> = {};
      if (question.type !== 'secretNoQuestion' && command.a % 2 === 0) {
        params.theme = command.text;
      }
      if (command.a % 3 === 0) {
        params.price = {
          minimum: command.a % 100,
          maximum: (command.a % 100) + 100,
          step: command.a % 10,
        };
      }
      if (command.b % 2 === 0) {
        params.selectionMode = SELECTION_MODES[command.b % SELECTION_MODES.length] ?? 'any';
      }
      return { op: 'question.setTypeParams', params: { question: questionRef, ...params } };
    }
    case 'forAll':
      return {
        op: 'question.setTypeParams',
        params: {
          question: questionRef,
          completionMode: command.b % 2 === 0 ? 'firstCorrect' : null,
        },
      };
    case 'stake':
    case 'stakeAll':
      return {
        op: 'question.setTypeParams',
        params: {
          question: questionRef,
          stakeVisibility: command.b % 2 === 0 ? 'visible' : 'hidden',
        },
      };
    default:
      return undefined;
  }
}

function buildCall(pkg: Package, command: CommandSpec): OpCall | undefined {
  const target = pick(allQuestions(pkg), command.q);
  if (target === undefined) {
    return undefined;
  }
  const question = target.question;
  const questionRef = { id: question.id };

  switch (command.kind) {
    case 'question.setPrice':
      return {
        op: 'question.setPrice',
        params: { question: questionRef, price: (command.a % 1001) - 1 },
      };
    case 'question.setType':
      return {
        op: 'question.setType',
        params: {
          question: questionRef,
          type: QUESTION_TYPES[command.b % QUESTION_TYPES.length] ?? '',
        },
      };
    case 'question.setTypeParams':
      return typeParamsCall(question, command);
    case 'question.setContent':
    case 'question.setAnswerContent': {
      const items = Array.from({ length: command.a % 3 }, (_, index) => ({
        type: 'text',
        value: `${command.text}${index}`,
      }));
      return { op: command.kind, params: { question: questionRef, items } };
    }
    case 'question.setAnswers':
      return {
        op: 'question.setAnswers',
        params: {
          question: questionRef,
          right: [command.text === '' ? 'Right' : command.text],
          wrong: command.b % 2 === 0 ? [] : [command.text],
        },
      };
    case 'question.setAnswerType': {
      if (command.a % 7 === 0) {
        return {
          op: 'question.setAnswerType',
          params: { question: questionRef, answerType: null },
        };
      }
      const answerType = ANSWER_TYPES[command.b % ANSWER_TYPES.length] ?? 'text';
      if (answerType === 'select') {
        return {
          op: 'question.setAnswerType',
          params: {
            question: questionRef,
            answerType,
            options: [command.text === '' ? 'A' : command.text, 'B'],
          },
        };
      }
      if (answerType === 'number' || answerType === 'point') {
        return {
          op: 'question.setAnswerType',
          params: { question: questionRef, answerType, deviation: command.a % 10 },
        };
      }
      return {
        op: 'question.setAnswerType',
        params: { question: questionRef, answerType },
      };
    }
    case 'question.setInfo':
      return {
        op: 'question.setInfo',
        params: { node: questionRef, authors: [command.text], comments: command.text },
      };
    case 'theme.setInfo':
      return {
        op: 'theme.setInfo',
        params: { node: { id: target.theme.id }, sources: [command.text] },
      };
    case 'round.setInfo':
      return {
        op: 'round.setInfo',
        params: { node: { id: target.round.id }, showmanComments: command.text },
      };
    case 'content.setText': {
      const param = question.params.find(
        (candidate) =>
          candidate.kind === 'content' &&
          (candidate.name === 'question' || candidate.name === 'answer') &&
          candidate.items.some((item) => item.type === 'text'),
      );
      if (param === undefined || param.kind !== 'content') {
        return undefined;
      }
      const index = param.items.findIndex((item) => item.type === 'text');
      return {
        op: 'content.setText',
        params: { question: questionRef, param: param.name, index, text: command.text },
      };
    }
    case 'question.duplicate':
      return {
        op: 'question.duplicate',
        params: {
          question: questionRef,
          toTheme: { id: target.theme.id },
          index: command.a % 2,
        },
      };
    default:
      return undefined;
  }
}

describe('question content ops properties (INV-M2, INV-M3)', () => {
  it('apply(inverse) restores the package and undo-all restores the initial package', () => {
    fc.assert(
      fc.property(fc.array(commandSpec, { maxLength: 12 }), (commands) => {
        const ctx = createOpContext();
        const initial = createTestPackage();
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
      { numRuns: 80 },
    );
  });
});
