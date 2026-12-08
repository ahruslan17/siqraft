import { describe, expect, it } from 'vitest';

import { createTestPackage } from '../model/test-fixtures.js';
import { coreQueries, QueryError } from './index.js';

const pkg = createTestPackage();

describe('query registry', () => {
  it('lists every public query in registration order', () => {
    expect(coreQueries.list().map((query) => query.name)).toEqual([
      'package.info',
      'tree',
      'node.get',
      'search',
      'media.list',
      'stats',
    ]);
  });

  it('returns a query by name', () => {
    expect(coreQueries.get('tree')?.description).toContain('tree');
    expect(coreQueries.get('missing')).toBeUndefined();
  });

  it('rejects unknown queries', () => {
    expect(() => coreQueries.run(pkg, { query: 'missing', params: {} })).toThrowError(
      expect.objectContaining({ code: 'query.unknown' }),
    );
  });

  it('rejects parameters that do not match the query schema', () => {
    expect(() => coreQueries.run(pkg, { query: 'tree', params: { depth: 4 } })).toThrow(QueryError);

    try {
      coreQueries.run(pkg, { query: 'search', params: { text: '' } });
      throw new Error('Expected search with empty text to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(QueryError);
      expect((error as QueryError).code).toBe('query.invalidParams');
    }
  });
});
