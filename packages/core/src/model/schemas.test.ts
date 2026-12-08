import { describe, expect, it } from 'vitest';

import { NodeRefSchema, PackageSchema } from './schemas.js';
import { createTestPackageInput } from './test-fixtures.js';

function packageWithFirstQuestion(patch: Record<string, unknown>): unknown {
  const pkg = createTestPackageInput();
  const [round, ...otherRounds] = pkg.rounds;
  if (round === undefined) {
    throw new Error('Fixture has no rounds');
  }
  const [theme, ...otherThemes] = round.themes;
  if (theme === undefined) {
    throw new Error('Fixture has no themes');
  }
  const [question, ...otherQuestions] = theme.questions;
  if (question === undefined) {
    throw new Error('Fixture has no questions');
  }

  return {
    ...pkg,
    rounds: [
      {
        ...round,
        themes: [
          { ...theme, questions: [{ ...question, ...patch }, ...otherQuestions] },
          ...otherThemes,
        ],
      },
      ...otherRounds,
    ],
  };
}

describe('PackageSchema', () => {
  it('accepts a valid package input', () => {
    const input = createTestPackageInput();
    expect(PackageSchema.parse(input)).toEqual(input);
  });

  it('rejects an extra key', () => {
    const input = { ...createTestPackageInput(), extras: [] };
    expect(PackageSchema.safeParse(input).success).toBe(false);
  });

  it('rejects a fractional price', () => {
    expect(PackageSchema.safeParse(packageWithFirstQuestion({ price: 1.5 })).success).toBe(false);
  });

  it('rejects an unknown param kind', () => {
    const params = [{ name: 'question', isRef: false, kind: 'weird', value: 'text' }];
    expect(PackageSchema.safeParse(packageWithFirstQuestion({ params })).success).toBe(false);
  });
});

describe('NodeRefSchema', () => {
  it('accepts an id ref and a path ref', () => {
    expect(NodeRefSchema.safeParse({ id: 'n1' }).success).toBe(true);
    expect(NodeRefSchema.safeParse({ path: 'r1.t2.q3' }).success).toBe(true);
  });

  it('rejects a ref with both id and path and an empty ref', () => {
    expect(NodeRefSchema.safeParse({ id: 'n1', path: 'r1' }).success).toBe(false);
    expect(NodeRefSchema.safeParse({}).success).toBe(false);
  });
});
