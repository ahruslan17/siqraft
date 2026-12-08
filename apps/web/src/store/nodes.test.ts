import { createEmptyPackage, createIdGenerator, emptyInfo } from '@siqraft/core';
import { describe, expect, it } from 'vitest';

import { toPackageJson } from '../backend/package-json.js';
import { findNode, firstNodeId } from './nodes.js';

function fixture() {
  const base = createEmptyPackage(createIdGenerator(), 'Test');
  const pkg = {
    ...base,
    rounds: [
      {
        id: 'n2',
        type: 'standart',
        name: 'Round 1',
        info: emptyInfo(),
        themes: [
          {
            id: 'n3',
            name: 'Theme',
            info: emptyInfo(),
            questions: [
              {
                id: 'n4',
                price: 100,
                type: '',
                info: emptyInfo(),
                script: null,
                params: [],
                right: [],
                wrong: [],
              },
            ],
          },
        ],
      },
    ],
  };

  return toPackageJson(pkg);
}

describe('node lookup', () => {
  it('finds nodes by id and builds canonical paths', () => {
    const pkg = fixture();
    expect(findNode(pkg, 'n4')).toMatchObject({ kind: 'question', path: 'r1.t1.q1' });
    expect(findNode(pkg, 'n3')).toMatchObject({ kind: 'theme', path: 'r1.t1' });
    expect(findNode(pkg, 'n2')).toMatchObject({ kind: 'round', path: 'r1' });
    expect(findNode(pkg, 'n1')).toMatchObject({ kind: 'package', path: '' });
    expect(findNode(pkg, 'missing')).toBeNull();
  });

  it('selects the first question, then falls back to a round', () => {
    expect(firstNodeId(fixture())).toBe('n4');

    const empty = toPackageJson(createEmptyPackage(createIdGenerator(), 'Empty'));
    expect(firstNodeId(empty)).toBe(empty.id);
  });
});
