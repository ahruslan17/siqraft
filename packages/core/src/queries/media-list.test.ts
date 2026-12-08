import { describe, expect, it } from 'vitest';

import type { Package } from '../model/index.js';
import { createTestPackage } from '../model/test-fixtures.js';
import { coreQueries, type MediaListItem } from './index.js';
import { createQueryTestPackage } from './test-fixtures.js';

function mediaList(pkg: Package, params: unknown = {}): MediaListItem[] {
  return coreQueries.run(pkg, { query: 'media.list', params }) as MediaListItem[];
}

describe('media.list', () => {
  it('is empty for a package without media', () => {
    expect(mediaList(createTestPackage())).toEqual([]);
  });

  it('lists every file with its category and size in stable order', () => {
    const result = mediaList(createQueryTestPackage());

    expect(result.map(({ category, name }) => `${category}/${name}`)).toEqual([
      'Images/logo.png',
      'Images/pic.png',
      'Images/unused.png',
      'Audio/s.mp3',
      'Audio/unused.mp3',
      'Video/v.mp4',
      'Html/h.html',
    ]);
    expect(result.find((entry) => entry.name === 'pic.png')?.size).toBe(20);
  });

  it('links files to every referencing node, including the package logo', () => {
    const result = mediaList(createQueryTestPackage());

    expect(result.find((entry) => entry.name === 'logo.png')?.usedBy).toEqual(['']);
    expect(result.find((entry) => entry.name === 'pic.png')?.usedBy).toEqual(['r1.t1.q1']);
    expect(result.find((entry) => entry.name === 's.mp3')?.usedBy).toEqual(['r1.t1.q1']);
    expect(result.find((entry) => entry.name === 'v.mp4')?.usedBy).toEqual(['r1.t1.q1']);
    expect(result.find((entry) => entry.name === 'h.html')?.usedBy).toEqual(['r1.t1.q1']);
  });

  it('leaves unused files with an empty usedBy list', () => {
    const result = mediaList(createQueryTestPackage());

    expect(result.find((entry) => entry.name === 'unused.png')).toEqual({
      category: 'Images',
      name: 'unused.png',
      size: 30,
      usedBy: [],
    });
    expect(result.find((entry) => entry.name === 'unused.mp3')?.usedBy).toEqual([]);
  });

  it('filters by category', () => {
    const audio = mediaList(createQueryTestPackage(), { category: 'Audio' });

    expect(audio.map((entry) => entry.name)).toEqual(['s.mp3', 'unused.mp3']);
  });
});
