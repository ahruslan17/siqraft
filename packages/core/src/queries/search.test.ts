import { describe, expect, it } from 'vitest';

import type { Package } from '../model/index.js';
import { createTestPackage } from '../model/test-fixtures.js';
import { coreQueries, type SearchMatch } from './index.js';
import { createQueryTestPackage } from './test-fixtures.js';

function search(pkg: Package, params: unknown): SearchMatch[] {
  return coreQueries.run(pkg, { query: 'search', params }) as SearchMatch[];
}

describe('search', () => {
  const pkg = createTestPackage();

  it('finds question texts in document order', () => {
    const matches = search(pkg, { text: 'question' });

    expect(matches.map((match) => match.path)).toEqual([
      'r1.t1.q1',
      'r1.t1.q2',
      'r1.t2.q1',
      'r2.t1.q1',
    ]);
    expect(matches.every((match) => match.field === 'question')).toBe(true);
    expect(matches[0]).toMatchObject({ id: 'n4', snippet: 'First question' });
  });

  it('ignores case', () => {
    expect(search(pkg, { text: 'FIRST' })).toMatchObject([{ path: 'r1.t1.q1', field: 'question' }]);
  });

  it('treats ё and е as the same letter', () => {
    const queryPkg = createQueryTestPackage();

    expect(search(queryPkg, { text: 'ежик', in: ['question'] })).toMatchObject([
      { path: 'r1.t1.q1', field: 'question' },
    ]);
    expect(search(queryPkg, { text: 'ЕЩЁ', in: ['question'] })).toMatchObject([
      { path: 'r1.t1.q1', field: 'question' },
    ]);
  });

  it('searches answers, themes and comments separately', () => {
    expect(search(pkg, { text: 'wrong', in: ['answer'] })).toMatchObject([
      { id: 'n5', path: 'r1.t1.q2', field: 'answer' },
    ]);
    expect(search(pkg, { text: 'Theme', in: ['theme'] })).toHaveLength(3);
    expect(search(pkg, { text: 'Right' })).toHaveLength(4);

    const comment = search(createQueryTestPackage(), { text: 'ежика', in: ['comment'] });
    expect(comment).toMatchObject([{ id: 'n4', path: 'r1.t1.q1', field: 'comment' }]);
    expect(comment[0]?.snippet).toContain('ёжика');
  });

  it('honours the limit', () => {
    expect(search(pkg, { text: 'question', limit: 2 }).map((match) => match.path)).toEqual([
      'r1.t1.q1',
      'r1.t1.q2',
    ]);
  });

  it('returns nothing when the requested field does not match', () => {
    expect(search(createQueryTestPackage(), { text: 'ежик', in: ['answer'] })).toEqual([]);
  });
});
