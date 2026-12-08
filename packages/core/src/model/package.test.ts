import { describe, expect, it } from 'vitest';

import { createIdGenerator } from './ids.js';
import { createEmptyPackage } from './package.js';

describe('createEmptyPackage', () => {
  it('applies the defaults from content-xml.md and dump.md', () => {
    const pkg = createEmptyPackage(createIdGenerator());

    expect(pkg.id).toBe('n1');
    expect(pkg.name).toBe('');
    expect(pkg.version).toBe(5);
    expect(pkg.difficulty).toBe(5);
    expect(pkg.rounds).toEqual([]);
    expect(pkg.tags).toEqual([]);
    expect(pkg.global).toEqual({ authors: [], sources: [] });
    expect(pkg.info).toEqual({ authors: [], sources: [], comments: '', showmanComments: '' });
    expect(pkg.quality).toBe(false);
    expect(pkg.media).toEqual({ Images: [], Audio: [], Video: [], Html: [] });
    expect(pkg.unknownEntries).toEqual([]);
  });

  it('accepts a name and takes the id from the generator', () => {
    let next = 0;
    const newId = () => {
      next += 1;
      return `custom-${next}`;
    };

    expect(createEmptyPackage(newId, 'My package')).toMatchObject({
      id: 'custom-1',
      name: 'My package',
    });
  });
});
