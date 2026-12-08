import { describe, expect, it } from 'vitest';

import { createEmptyPackage, createIdGenerator, type Package } from '../model/index.js';
import { createTestPackage } from '../model/test-fixtures.js';
import { coreQueries, type StatsResult } from './index.js';
import { createQueryTestPackage } from './test-fixtures.js';

function stats(pkg: Package): StatsResult {
  return coreQueries.run(pkg, { query: 'stats', params: {} }) as StatsResult;
}

describe('stats', () => {
  it('counts prices by round in ascending order', () => {
    const result = stats(createTestPackage());

    expect(result.pricesByRound).toHaveLength(2);
    expect(result.pricesByRound[0]).toMatchObject({
      path: 'r1',
      title: 'Round One',
      type: 'standart',
      prices: [
        { price: 100, count: 1 },
        { price: 200, count: 1 },
        { price: 300, count: 1 },
      ],
    });
    expect(result.pricesByRound[1]).toMatchObject({
      path: 'r2',
      title: 'Final',
      type: 'final',
      prices: [{ price: 0, count: 1 }],
    });
  });

  it('counts question types in format order', () => {
    const result = stats(createTestPackage());

    expect(result.questionTypes).toEqual([
      { type: '', count: 2 },
      { type: 'secret', count: 1 },
      { type: 'noRisk', count: 1 },
    ]);
  });

  it('reports media share, empty themes and average text length', () => {
    const base = stats(createTestPackage());
    expect(base.media).toEqual({ questions: 4, withMedia: 0, ratio: 0 });
    expect(base.emptyThemes).toEqual([]);
    expect(base.averageTextLength).toBe(14.25);

    const extended = stats(createQueryTestPackage());
    expect(extended.media).toEqual({ questions: 4, withMedia: 1, ratio: 0.25 });
    expect(extended.emptyThemes).toEqual([{ id: 'n11', path: 'r1.t3', title: 'Empty Theme' }]);
  });

  it('handles an empty package', () => {
    const result = stats(createEmptyPackage(createIdGenerator()));

    expect(result.pricesByRound).toEqual([]);
    expect(result.questionTypes).toEqual([]);
    expect(result.media).toEqual({ questions: 0, withMedia: 0, ratio: 0 });
    expect(result.emptyThemes).toEqual([]);
    expect(result.averageTextLength).toBe(0);
  });
});
