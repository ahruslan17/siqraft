import { describe, expect, it } from 'vitest';

import {
  defaultPlacement,
  emptyInfo,
  type ContentItem,
  type MediaEntry,
  type Package,
  type Param,
  type Question,
} from '../../model/types.js';
import { createTestPackage } from '../../model/test-fixtures.js';
import { OpError } from '../errors.js';
import { coreRegistry } from '../registry.js';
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

function snapshot(pkg: Package): unknown {
  const media = Object.fromEntries(
    Object.entries(pkg.media).map(([category, entries]) => [
      category,
      entries.map((item) => ({ name: item.name, size: item.size, bytes: [...item.data()] })),
    ]),
  );
  return { ...pkg, media };
}

function expectInverse(pkg: Package, result: OpResult): void {
  const back = applyOp(result.pkg, result.inverse.op, result.inverse.params);
  expect(snapshot(back.pkg)).toEqual(snapshot(pkg));
}

function entry(name: string, bytes: readonly number[]): MediaEntry {
  const data = new Uint8Array(bytes);
  return { name, size: data.length, data: () => data };
}

function refItem(type: string, value: string): ContentItem {
  return {
    type,
    value,
    isRef: true,
    placement: defaultPlacement(type),
    durationMs: 0,
    waitForFinish: true,
  };
}

function content(name: string, ...items: ContentItem[]): Param {
  return { name, isRef: false, kind: 'content', items };
}

function mediaPackage(): Package {
  const question: Question = {
    id: 'q1',
    price: 100,
    type: '',
    info: emptyInfo(),
    script: [
      {
        type: 'showContent',
        params: [content('content', refItem('image', 'pic.png'), refItem('audio', 'pic.png'))],
      },
    ],
    params: [
      content('question', refItem('image', 'pic.png')),
      content('answer', refItem('image', 'pic.png')),
    ],
    right: ['Right'],
    wrong: [],
  };

  return {
    ...createTestPackage(),
    logo: '@pic.png',
    media: {
      Images: [entry('pic.png', [1, 2, 3]), entry('other.png', [4])],
      Audio: [entry('pic.png', [5])],
      Video: [entry('movie.mp4', [6])],
      Html: [entry('page.html', [7])],
    },
    rounds: [
      {
        id: 'r1',
        name: 'Round',
        type: 'standart',
        info: emptyInfo(),
        themes: [{ id: 't1', name: 'Theme', info: emptyInfo(), questions: [question] }],
      },
    ],
  };
}

describe('media.add', () => {
  it('adds bytes, sanitizes the name and returns the created media ref', () => {
    const pkg = createTestPackage();
    const data = new Uint8Array([1, 2, 3]);
    const result = applyOp(pkg, 'media.add', { category: 'Images', name: '100%.png', data });

    expect(result.created).toEqual({ category: 'Images', name: '100.png' });
    const added = result.pkg.media.Images.at(-1);
    expect(added?.name).toBe('100.png');
    expect(added?.size).toBe(3);
    expect([...(added?.data() ?? [])]).toEqual([1, 2, 3]);
    expectInverse(pkg, result);
  });

  it('uniquifies a name that is already taken', () => {
    const pkg = mediaPackage();
    const result = applyOp(pkg, 'media.add', {
      category: 'Images',
      name: 'pic.png',
      data: new Uint8Array([9]),
    });

    expect(result.created).toEqual({ category: 'Images', name: 'pic_0.png' });
    expect(result.pkg.media.Images.map((item) => item.name)).toEqual([
      'pic.png',
      'other.png',
      'pic_0.png',
    ]);
  });

  it('allows the same content under different names', () => {
    const pkg = createTestPackage();
    const data = new Uint8Array([1]);
    const first = applyOp(pkg, 'media.add', { category: 'Audio', name: 'a.mp3', data });
    const second = applyOp(first.pkg, 'media.add', { category: 'Audio', name: 'b.mp3', data });

    expect(second.pkg.media.Audio.map((item) => item.name)).toEqual(['a.mp3', 'b.mp3']);
  });

  it('rejects an invalid category and non-byte data', () => {
    const pkg = createTestPackage();
    expectOpError(
      () =>
        applyOp(pkg, 'media.add', {
          category: 'Texts',
          name: 'a.png',
          data: new Uint8Array([1]),
        }),
      'op.invalidParams',
    );
    expectOpError(
      () => applyOp(pkg, 'media.add', { category: 'Images', name: 'a.png', data: [1] }),
      'op.invalidParams',
    );
  });
});

describe('media.remove', () => {
  it('removes an unused file and restores bytes and position through the inverse', () => {
    const pkg = mediaPackage();
    const result = applyOp(pkg, 'media.remove', { category: 'Images', name: 'other.png' });

    expect(result.pkg.media.Images.map((item) => item.name)).toEqual(['pic.png']);
    expectInverse(pkg, result);
  });

  it('refuses to remove a file used by a question', () => {
    const pkg = mediaPackage();
    let message = '';
    try {
      applyOp(pkg, 'media.remove', { category: 'Images', name: 'pic.png' });
    } catch (error) {
      expect(error).toBeInstanceOf(OpError);
      expect((error as OpError).code).toBe('media.inUse');
      message = (error as OpError).message;
    }
    expect(message).toContain('r1.t1.q1');
    expect(message).toContain('package.logo');
  });

  it('force removes a used file and leaves its references', () => {
    const pkg = mediaPackage();
    const result = applyOp(pkg, 'media.remove', {
      category: 'Images',
      name: 'pic.png',
      force: true,
    });

    expect(result.pkg.media.Images.map((item) => item.name)).toEqual(['other.png']);
    expect(result.pkg.logo).toBe('@pic.png');
    expectInverse(pkg, result);
  });

  it('rejects a missing file and an invalid category', () => {
    const pkg = mediaPackage();
    expectOpError(
      () => applyOp(pkg, 'media.remove', { category: 'Images', name: 'missing.png' }),
      'media.notFound',
    );
    expectOpError(
      () => applyOp(pkg, 'media.remove', { category: 'Texts', name: 'pic.png' }),
      'op.invalidParams',
    );
  });
});

describe('media.rename', () => {
  it('rewrites references in questions, answers, scripts and the logo', () => {
    const pkg = mediaPackage();
    const result = applyOp(pkg, 'media.rename', {
      category: 'Images',
      name: 'pic.png',
      newName: 'logo.png',
    });

    const theme = result.pkg.rounds[0]?.themes[0];
    const question = theme?.questions[0];
    const questionParam = question?.params[0];
    expect(questionParam?.kind).toBe('content');
    const questionItems = questionParam?.kind === 'content' ? questionParam.items : [];
    expect(questionItems[0]?.value).toBe('logo.png');
    const answerParam = question?.params[1];
    const answerItems = answerParam?.kind === 'content' ? answerParam.items : [];
    expect(answerItems[0]?.value).toBe('logo.png');

    const stepParam = question?.script?.[0]?.params[0];
    expect(stepParam?.kind).toBe('content');
    const items = stepParam?.kind === 'content' ? stepParam.items : [];
    expect(items[0]?.value).toBe('logo.png');
    expect(items[1]?.value).toBe('pic.png');

    expect(result.pkg.media.Images.map((item) => item.name)).toEqual(['logo.png', 'other.png']);
    expect(result.pkg.media.Audio.map((item) => item.name)).toEqual(['pic.png']);
    expect(result.pkg.logo).toBe('@logo.png');
    expectInverse(pkg, result);
  });

  it('sanitizes the new name and avoids collisions', () => {
    const pkg = mediaPackage();
    const sanitized = applyOp(pkg, 'media.rename', {
      category: 'Images',
      name: 'pic.png',
      newName: '100%.png',
    });
    expect(sanitized.pkg.media.Images.map((item) => item.name)).toEqual(['100.png', 'other.png']);

    const collided = applyOp(pkg, 'media.rename', {
      category: 'Images',
      name: 'pic.png',
      newName: 'other.png',
    });
    expect(collided.pkg.media.Images.map((item) => item.name)).toEqual([
      'other_0.png',
      'other.png',
    ]);
    expect(collided.pkg.logo).toBe('@other_0.png');
  });

  it('rejects a missing file and an invalid category', () => {
    const pkg = mediaPackage();
    expectOpError(
      () =>
        applyOp(pkg, 'media.rename', {
          category: 'Images',
          name: 'missing.png',
          newName: 'x.png',
        }),
      'media.notFound',
    );
    expectOpError(
      () => applyOp(pkg, 'media.rename', { category: 'Texts', name: 'pic.png', newName: 'x.png' }),
      'op.invalidParams',
    );
  });
});

describe('media registry', () => {
  it('registers public and internal media operations', () => {
    const publicNames = coreRegistry.list().map((def) => def.name);
    const allNames = coreRegistry.list({ includeInternal: true }).map((def) => def.name);

    expect(publicNames).toEqual(
      expect.arrayContaining(['media.add', 'media.remove', 'media.rename']),
    );
    expect(allNames).toEqual(
      expect.arrayContaining(['_media.delete', '_media.insert', '_media.rename']),
    );
  });
});
