import { describe, expect, it } from 'vitest';

import type { Package } from '../model/index.js';
import { createTestPackage } from '../model/test-fixtures.js';
import { coreQueries, QueryError, type TreeNode } from './index.js';
import { createQueryTestPackage } from './test-fixtures.js';

function tree(pkg: Package, params: unknown = {}): TreeNode {
  return coreQueries.run(pkg, { query: 'tree', params }) as TreeNode;
}

function find(node: TreeNode, path: string): TreeNode | undefined {
  if (node.path === path) {
    return node;
  }
  for (const child of node.children) {
    const found = find(child, path);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

describe('tree', () => {
  const pkg = createTestPackage();

  it('returns the package, rounds, themes and questions by default', () => {
    const root = tree(pkg);

    expect(root.kind).toBe('package');
    expect(root.title).toBe('Fixture');
    expect(root.children.map((node) => node.path)).toEqual(['r1', 'r2']);
    expect(root.children[0]?.children.map((node) => node.path)).toEqual(['r1.t1', 'r1.t2']);
    expect(root.children[0]?.children[0]?.children.map((node) => node.path)).toEqual([
      'r1.t1.q1',
      'r1.t1.q2',
    ]);
  });

  it('describes questions with price, type and flags', () => {
    const root = tree(pkg);
    const first = find(root, 'r1.t1.q1');
    const special = find(root, 'r1.t1.q2');

    expect(first).toMatchObject({
      id: 'n4',
      kind: 'question',
      title: 'First question',
      price: 100,
      flags: [],
    });
    expect(first?.type).toBeUndefined();
    expect(special).toMatchObject({
      id: 'n5',
      title: 'Second question',
      price: 200,
      type: 'secret',
      flags: ['special'],
    });
  });

  it('limits depth to levels below the root', () => {
    const one = tree(pkg, { depth: 1 });
    expect(one.children.map((node) => node.path)).toEqual(['r1', 'r2']);
    expect(one.children[0]?.children).toEqual([]);

    const two = tree(pkg, { depth: 2 });
    expect(two.children[0]?.children.map((node) => node.path)).toEqual(['r1.t1', 'r1.t2']);
    expect(two.children[0]?.children[0]?.children).toEqual([]);
  });

  it('starts at the node given by under, by path and by id', () => {
    const theme = tree(pkg, { under: { path: 'r1.t2' }, depth: 1 });
    expect(theme).toMatchObject({ kind: 'theme', id: 'n6', path: 'r1.t2' });
    expect(theme.children.map((node) => node.path)).toEqual(['r1.t2.q1']);

    const question = tree(pkg, { under: { id: 'n10' } });
    expect(question).toMatchObject({ kind: 'question', id: 'n10', path: 'r2.t1.q1' });
    expect(question.children).toEqual([]);
  });

  it('reports missing nodes', () => {
    try {
      tree(pkg, { under: { path: 'r9' } });
      throw new Error('Expected a missing node error');
    } catch (error) {
      expect(error).toBeInstanceOf(QueryError);
      expect((error as QueryError).code).toBe('node.notFound');
    }
  });

  it('detects media flags and truncates long titles to 80 characters', () => {
    const queryPkg = createQueryTestPackage();
    const root = tree(queryPkg);

    expect(find(root, 'r1.t1.q1')?.flags).toEqual(['hasImage', 'hasAudio', 'hasVideo', 'hasHtml']);
    expect(find(root, 'r1.t2.q1')?.title).toHaveLength(80);
  });
});
