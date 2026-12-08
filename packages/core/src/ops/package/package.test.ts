import { describe, expect, it } from 'vitest';

import type { GlobalAuthor, Package } from '../../model/types.js';
import { createTestPackage } from '../../model/test-fixtures.js';
import { OpError } from '../errors.js';
import { applyOp } from '../test-utils.js';
import type { OpResult } from '../types.js';

function expectOpError(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(OpError);
    expect((error as OpError).code).toBe(code);
    return;
  }
  throw new Error(`Expected OpError ${code}`);
}

function expectInverse(pkg: Package, result: OpResult): void {
  const back = applyOp(result.pkg, result.inverse.op, result.inverse.params);
  expect(back.pkg).toEqual(pkg);
}

function packageWithImage(): Package {
  const pkg = createTestPackage();
  return {
    ...pkg,
    media: {
      ...pkg.media,
      Images: [{ name: 'pic.png', size: 3, data: () => new Uint8Array([1, 2, 3]) }],
    },
  };
}

const author: GlobalAuthor = {
  id: 'a2',
  name: 'Other',
  secondName: 'Second',
  surname: 'Surname',
  country: 'Country',
  city: 'City',
};

describe('package.setMeta', () => {
  it('updates fields partially and reverses to the previous values', () => {
    const pkg = packageWithImage();
    const result = applyOp(pkg, 'package.setMeta', {
      name: 'Renamed',
      difficulty: 3,
      tags: ['a', 'b'],
      language: 'en-US',
    });

    expect(result.pkg).toMatchObject({
      name: 'Renamed',
      difficulty: 3,
      tags: ['a', 'b'],
      language: 'en-US',
      packageId: pkg.packageId,
    });
    expect(result.changed).toEqual([{ id: pkg.id }]);
    expectInverse(pkg, result);
  });

  it('stores a logo file name as `@name`', () => {
    const pkg = packageWithImage();
    const result = applyOp(pkg, 'package.setMeta', { logo: 'pic.png' });
    expect(result.pkg.logo).toBe('@pic.png');
    expectInverse(pkg, result);
  });

  it('keeps an external logo URL and clears the logo with null', () => {
    const pkg = packageWithImage();
    const external = applyOp(pkg, 'package.setMeta', { logo: 'https://example.com/logo.png' });
    expect(external.pkg.logo).toBe('https://example.com/logo.png');

    const clearedPkg = { ...external.pkg, logo: '@pic.png' };
    const cleared = applyOp(clearedPkg, 'package.setMeta', { logo: null });
    expect(cleared.pkg.logo).toBe('');
    expectInverse(clearedPkg, cleared);
  });

  it('rejects a logo name that is not in Images', () => {
    const pkg = packageWithImage();
    expectOpError(() => applyOp(pkg, 'package.setMeta', { logo: 'missing.png' }), 'media.notFound');
  });

  it('rejects out-of-range difficulty and unknown fields', () => {
    const pkg = packageWithImage();
    expectOpError(() => applyOp(pkg, 'package.setMeta', { difficulty: 11 }), 'op.invalidParams');
    expectOpError(() => applyOp(pkg, 'package.setMeta', { unknown: true }), 'op.invalidParams');
  });
});

describe('package.setQuality', () => {
  it('sets the flag and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'package.setQuality', { quality: !pkg.quality });
    expect(result.pkg.quality).toBe(!pkg.quality);
    expectInverse(pkg, result);
  });
});

describe('package.setGlobal', () => {
  it('replaces provided lists, keeps omitted ones and reverses', () => {
    const pkg = createTestPackage();
    const authorsOnly = applyOp(pkg, 'package.setGlobal', { authors: [author] });

    expect(authorsOnly.pkg.global.authors).toEqual([author]);
    expect(authorsOnly.pkg.global.sources).toEqual(pkg.global.sources);
    expectInverse(pkg, authorsOnly);

    const both = applyOp(pkg, 'package.setGlobal', { authors: [], sources: [] });
    expect(both.pkg.global).toEqual({ authors: [], sources: [] });
    expectInverse(pkg, both);
  });
});

describe('package.setInfo', () => {
  it('updates only the provided info fields and reverses', () => {
    const pkg = createTestPackage();
    const result = applyOp(pkg, 'package.setInfo', {
      comments: 'New comment',
      authors: ['Author'],
    });

    expect(result.pkg.info).toEqual({
      ...pkg.info,
      comments: 'New comment',
      authors: ['Author'],
    });
    expectInverse(pkg, result);
  });
});
