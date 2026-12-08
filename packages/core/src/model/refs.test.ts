import { describe, expect, it } from 'vitest';

import {
  InvalidPathError,
  parsePath,
  pathOf,
  resolveRef,
  walk,
  type ResolvedNode,
} from './refs.js';
import { createTestPackage } from './test-fixtures.js';

const pkg = createTestPackage();

function mustResolve(ref: Parameters<typeof resolveRef>[1]): ResolvedNode {
  const node = resolveRef(pkg, ref);
  if (node === undefined) {
    throw new Error(`Expected ${JSON.stringify(ref)} to resolve`);
  }
  return node;
}

describe('resolveRef', () => {
  it('resolves the package by empty path and by pkg alias', () => {
    for (const path of ['', 'pkg']) {
      const node = mustResolve({ path });
      expect(node.kind).toBe('package');
      expect(node.path).toBe('');
      expect(node.node).toBe(pkg);
    }
  });

  it('resolves a round by path', () => {
    const node = mustResolve({ path: 'r1' });
    expect(node.kind).toBe('round');
    expect(node.path).toBe('r1');
    expect(node.indices).toEqual([0]);
    expect(node.node.id).toBe('n2');
  });

  it('resolves a theme by path', () => {
    const node = mustResolve({ path: 'r1.t2' });
    expect(node.kind).toBe('theme');
    expect(node.path).toBe('r1.t2');
    expect(node.indices).toEqual([0, 1]);
    expect(node.node.id).toBe('n6');
  });

  it('resolves a question by path', () => {
    const node = mustResolve({ path: 'r2.t1.q1' });
    expect(node.kind).toBe('question');
    expect(node.path).toBe('r2.t1.q1');
    expect(node.indices).toEqual([1, 0, 0]);
    expect(node.node.id).toBe('n10');
  });

  it('resolves every level by id', () => {
    expect(mustResolve({ id: 'n1' }).kind).toBe('package');
    expect(mustResolve({ id: 'n2' }).kind).toBe('round');
    expect(mustResolve({ id: 'n6' }).kind).toBe('theme');
    expect(mustResolve({ id: 'n10' }).kind).toBe('question');
    expect(mustResolve({ id: 'n4' }).path).toBe('r1.t1.q1');
  });

  it('returns undefined for missing ids and out-of-range paths', () => {
    expect(resolveRef(pkg, { id: 'n999' })).toBeUndefined();
    expect(resolveRef(pkg, { path: 'r3' })).toBeUndefined();
    expect(resolveRef(pkg, { path: 'r1.t3' })).toBeUndefined();
    expect(resolveRef(pkg, { path: 'r1.t1.q3' })).toBeUndefined();
  });

  it('round-trips path -> node -> path for every node', () => {
    walk(pkg, (node) => {
      const byPath = mustResolve({ path: node.path });
      expect(byPath.node.id).toBe(node.node.id);
      expect(pathOf(pkg, node.node.id)).toBe(node.path);
      expect(mustResolve({ id: node.node.id }).path).toBe(node.path);
    });
  });
});

describe('walk', () => {
  it('visits nodes in document order', () => {
    const paths: string[] = [];
    walk(pkg, (node) => paths.push(node.path));

    expect(paths).toEqual([
      '',
      'r1',
      'r1.t1',
      'r1.t1.q1',
      'r1.t1.q2',
      'r1.t2',
      'r1.t2.q1',
      'r2',
      'r2.t1',
      'r2.t1.q1',
    ]);
  });
});

describe('parsePath', () => {
  it('parses valid paths', () => {
    expect(parsePath('')).toEqual({ kind: 'package', indices: [] });
    expect(parsePath('pkg')).toEqual({ kind: 'package', indices: [] });
    expect(parsePath('r1')).toEqual({ kind: 'round', indices: [0] });
    expect(parsePath('r1.t3')).toEqual({ kind: 'theme', indices: [0, 2] });
    expect(parsePath('r1.t3.q2')).toEqual({ kind: 'question', indices: [0, 2, 1] });
  });

  it.each(['r0', 'r1.q1', 'x', 'r1.t1.q1.z', 'r1.t0', 'r01'])('rejects invalid path %s', (path) => {
    expect(() => parsePath(path)).toThrow(InvalidPathError);
  });
});
