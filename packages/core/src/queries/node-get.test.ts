import { describe, expect, it } from 'vitest';

import type { Package } from '../model/index.js';
import { createTestPackage } from '../model/test-fixtures.js';
import { coreQueries, QueryError, type NodeGetResult } from './index.js';
import { createQueryTestPackage } from './test-fixtures.js';

function nodeGet(pkg: Package, node: unknown): NodeGetResult {
  return coreQueries.run(pkg, { query: 'node.get', params: { node } }) as NodeGetResult;
}

function must<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('Fixture is missing a node');
  }
  return value;
}

describe('node.get', () => {
  it('returns a question with params, answers and info', () => {
    const pkg = createTestPackage();
    const expected = must(must(must(pkg.rounds[0]).themes[0]).questions[1]);
    const result = nodeGet(pkg, { path: 'r1.t1.q2' });

    expect(result.kind).toBe('question');
    if (result.kind !== 'question') {
      throw new Error('Expected a question');
    }

    expect(result.id).toBe('n5');
    expect(result.path).toBe('r1.t1.q2');
    expect(result.node).toEqual(expected);
    expect(result.node.params).toEqual(expected.params);
    expect(result.node.right).toEqual(['Right', 'Also right']);
    expect(result.node.wrong).toEqual(['Wrong']);
  });

  it('returns rounds and themes by id', () => {
    const pkg = createTestPackage();

    expect(nodeGet(pkg, { id: 'n2' })).toMatchObject({ kind: 'round', path: 'r1' });
    expect(nodeGet(pkg, { id: 'n6' })).toMatchObject({ kind: 'theme', path: 'r1.t2' });
  });

  it('returns a JSON-safe package snapshot', () => {
    const result = nodeGet(createQueryTestPackage(), { path: '' });

    expect(result.kind).toBe('package');
    if (result.kind !== 'package') {
      throw new Error('Expected the package node');
    }

    expect(result.id).toBe('n1');
    expect(result.path).toBe('');
    expect(result.node.media.Images).toEqual([
      { name: 'logo.png', size: 10 },
      { name: 'pic.png', size: 20 },
      { name: 'unused.png', size: 30 },
    ]);
    expect(result.node.unknownEntries).toEqual([
      { name: 'extra.bin', method: 0, size: 3, crc32: 0 },
    ]);
    expect(result.node.media.Images[0]).not.toHaveProperty('data');

    const roundTripped: unknown = JSON.parse(JSON.stringify(result));
    expect(roundTripped).toEqual(result);
  });

  it('reports missing and malformed references', () => {
    const pkg = createTestPackage();

    for (const ref of [{ id: 'n999' }, { path: 'r9' }, { path: 'r1.q1' }]) {
      try {
        nodeGet(pkg, ref);
        throw new Error(`Expected ${JSON.stringify(ref)} to fail`);
      } catch (error) {
        expect(error).toBeInstanceOf(QueryError);
        expect((error as QueryError).code).toBe('node.notFound');
      }
    }
  });
});
