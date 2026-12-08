import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { MediaCategory } from './types.js';
import { entryName, escapeUriString, sanitizeMediaName, unescapeDataString } from './uri.js';

interface NameCase {
  name: string;
  category: MediaCategory;
  entry: string;
}

/** docs/format/container.md §3.1 rows 1-9. */
const NAME_CASES: readonly NameCase[] = [
  { name: 'sample-3s.mp3', category: 'Audio', entry: 'Audio/sample-3s.mp3' },
  {
    name: 'sample-boat-400x300.png',
    category: 'Images',
    entry: 'Images/sample-boat-400x300.png',
  },
  {
    name: 'videoplayback (8)_2 (1).mp4',
    category: 'Video',
    entry: 'Video/videoplayback%20(8)_2%20(1).mp4',
  },
  {
    name: '[alliance]  King of Baking Kim Tak Goo E17-0-47-21-574.jpg',
    category: 'Images',
    entry: 'Images/[alliance]%20%20King%20of%20Baking%20Kim%20Tak%20Goo%20E17-0-47-21-574.jpg',
  },
  { name: 'test.html', category: 'Html', entry: 'Html/test.html' },
  {
    name: 'вопрос 1.png',
    category: 'Images',
    entry: 'Images/%D0%B2%D0%BE%D0%BF%D1%80%D0%BE%D1%81%201.png',
  },
  { name: 'a+b.mp3', category: 'Audio', entry: 'Audio/a+b.mp3' },
  { name: 'a#b.png', category: 'Images', entry: 'Images/a#b.png' },
  { name: 'A B.MP3', category: 'Audio', entry: 'Audio/A%20B.MP3' },
];

describe('entryName (INV-F5)', () => {
  it.each(NAME_CASES)('encodes $name as $entry', ({ name, category, entry }) => {
    expect(entryName(category, name)).toBe(entry);
  });

  it.each(NAME_CASES)('finds $name back from $entry', ({ name, entry }) => {
    const lastSegment = entry.slice(entry.indexOf('/') + 1);
    expect(unescapeDataString(lastSegment)).toBe(name);
  });

  it('sanitizes row 10 before escaping (percent is removed)', () => {
    const sanitized = sanitizeMediaName('100%.png', new Set());
    expect(sanitized).toBe('100.png');
    expect(entryName('Images', sanitized)).toBe('Images/100.png');
  });

  it('escapes a bare percent as %25', () => {
    expect(escapeUriString('100%.png')).toBe('100%25.png');
  });
});

describe('escapeUriString', () => {
  it('leaves RFC 3986 reserved and unreserved characters untouched', () => {
    const reserved = "!#$&'()*+,-./:;=?@[]_~";
    expect(escapeUriString(reserved)).toBe(reserved);
  });

  it('keeps letter case and escapes spaces', () => {
    expect(escapeUriString('A B.MP3')).toBe('A%20B.MP3');
  });

  it('percent-encodes non-ASCII as upper-case UTF-8', () => {
    expect(escapeUriString('вопрос 1.png')).toBe('%D0%B2%D0%BE%D0%BF%D1%80%D0%BE%D1%81%201.png');
    expect(escapeUriString('😀')).toBe('%F0%9F%98%80');
  });

  it('replaces unpaired surrogates with U+FFFD like .NET Rune', () => {
    expect(escapeUriString('\ud800')).toBe('%EF%BF%BD');
  });
});

describe('unescapeDataString', () => {
  it('decodes UTF-8 percent escapes', () => {
    expect(unescapeDataString('%D0%B2%D0%BE%D0%BF%D1%80%D0%BE%D1%81%201.png')).toBe('вопрос 1.png');
  });

  it('keeps invalid escapes and invalid UTF-8 sequences verbatim', () => {
    expect(unescapeDataString('%zz%20%')).toBe('%zz %');
    expect(unescapeDataString('%C3%28')).toBe('%C3(');
    expect(unescapeDataString('%E2%82')).toBe('%E2%82');
  });

  it('is case-insensitive for hex digits', () => {
    expect(unescapeDataString('%d0%b2')).toBe('в');
  });
});

describe('escapeUriString / unescapeDataString round-trip', () => {
  it('restores any string without percent', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'grapheme' }).map((value) => value.replace(/%/g, '')),
        (value) => unescapeDataString(escapeUriString(value)) === value,
      ),
    );
  });
});

describe('sanitizeMediaName', () => {
  it('removes percent signs like SIQuester', () => {
    expect(sanitizeMediaName('a%b%c.png', new Set())).toBe('abc.png');
  });

  it('replaces slashes and backslashes with underscore', () => {
    expect(sanitizeMediaName('a/b\\c.png', new Set())).toBe('a_b_c.png');
  });

  it('replaces control characters with underscore', () => {
    expect(sanitizeMediaName('a\u0001b\u007fc.png', new Set())).toBe('a_b_c.png');
  });

  it('falls back to file for an empty result', () => {
    expect(sanitizeMediaName('', new Set())).toBe('file');
    expect(sanitizeMediaName('%%%', new Set())).toBe('file');
  });

  it('adds _0, _1 suffixes before the extension on collisions', () => {
    expect(sanitizeMediaName('x.png', new Set(['x.png']))).toBe('x_0.png');
    expect(sanitizeMediaName('x.png', new Set(['x.png', 'x_0.png']))).toBe('x_1.png');
  });

  it('uses suffixes for names without an extension', () => {
    expect(sanitizeMediaName('x', new Set(['x']))).toBe('x_0');
  });
});
