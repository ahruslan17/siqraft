import { describe, expect, it } from 'vitest';

import { createTestPackage } from './test-fixtures.js';
import type { Param } from './types.js';

// Field names from docs/format/dump.md. The dump names the XML package id
// `package.id`; the model stores it as `packageId` and keeps the node id separate.
const DUMP_PACKAGE_KEYS = [
  'name',
  'version',
  'id',
  'restriction',
  'date',
  'publisher',
  'contactUri',
  'difficulty',
  'logo',
  'language',
  'tags',
  'global',
  'info',
  'rounds',
];

function sorted(keys: readonly string[]): string[] {
  return [...keys].sort();
}

function first<T>(items: readonly T[]): T {
  const [item] = items;
  if (item === undefined) {
    throw new Error('Expected a non-empty list');
  }
  return item;
}

function paramKeys(param: Param): string[] {
  return Object.keys(param);
}

describe('model fields match docs/format/dump.md', () => {
  const pkg = createTestPackage();

  it('matches package fields (packageId is the dump id)', () => {
    // The dump keeps `quality` beside `package`; C01 places it inside the model,
    // so it is compared through the dump's top-level `quality` flag instead.
    const modelKeys = Object.keys(pkg)
      .filter(
        (key) => key !== 'id' && key !== 'media' && key !== 'unknownEntries' && key !== 'quality',
      )
      .map((key) => (key === 'packageId' ? 'id' : key));

    expect(sorted(modelKeys)).toEqual(sorted(DUMP_PACKAGE_KEYS));
    expect(typeof pkg.quality).toBe('boolean');
    expect(sorted(Object.keys(pkg.media))).toEqual(sorted(['Images', 'Audio', 'Video', 'Html']));
  });

  it('matches global, info, round, theme and question fields', () => {
    expect(sorted(Object.keys(pkg.global))).toEqual(sorted(['authors', 'sources']));
    expect(sorted(Object.keys(first(pkg.global.authors)))).toEqual(
      sorted(['id', 'name', 'secondName', 'surname', 'country', 'city']),
    );
    expect(sorted(Object.keys(first(pkg.global.sources)))).toEqual(
      sorted(['id', 'author', 'title', 'year', 'publish', 'city']),
    );
    expect(sorted(Object.keys(pkg.info))).toEqual(
      sorted(['authors', 'sources', 'comments', 'showmanComments']),
    );

    const round = first(pkg.rounds);
    expect(sorted(Object.keys(round).filter((key) => key !== 'id'))).toEqual(
      sorted(['name', 'type', 'info', 'themes']),
    );

    const theme = first(round.themes);
    expect(sorted(Object.keys(theme).filter((key) => key !== 'id'))).toEqual(
      sorted(['name', 'info', 'questions']),
    );

    const question = first(theme.questions);
    expect(sorted(Object.keys(question).filter((key) => key !== 'id'))).toEqual(
      sorted(['price', 'type', 'info', 'script', 'params', 'right', 'wrong']),
    );
  });

  it('matches content item and param fields', () => {
    const question = first(first(first(createTestPackage().rounds).themes).questions);
    const item = first(first(question.params.filter((param) => param.kind === 'content')).items);
    expect(sorted(Object.keys(item))).toEqual(
      sorted(['type', 'value', 'isRef', 'placement', 'durationMs', 'waitForFinish']),
    );

    const pkg = createTestPackage();
    const secretQuestion = first(first(first(pkg.rounds).themes).questions.slice(1));
    const [simple, numberSet, , content] = secretQuestion.params;

    const keys = (param: Param | undefined): string[] =>
      param === undefined ? [] : sorted(paramKeys(param));

    expect(keys(simple)).toEqual(sorted(['name', 'isRef', 'kind', 'value']));
    expect(keys(numberSet)).toEqual(
      sorted(['name', 'isRef', 'kind', 'minimum', 'maximum', 'step']),
    );
    expect(keys(content)).toEqual(sorted(['name', 'isRef', 'kind', 'items']));

    const script = secretQuestion.script ?? [];
    const group = first(first(script).params.slice(1));
    expect(sorted(paramKeys(group))).toEqual(sorted(['name', 'isRef', 'kind', 'params']));
  });
});
