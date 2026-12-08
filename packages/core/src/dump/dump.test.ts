import { describe, expect, it } from 'vitest';

import { GOLDEN_DUMP } from './golden.js';
import { dumpPackage } from './dump.js';
import { encodeUtf8 } from '../container/utf8.js';
import { createTestPackage } from '../model/test-fixtures.js';
import type { MediaEntry, Package } from '../model/types.js';

const GOLDEN = GOLDEN_DUMP;

function media(name: string, text: string): MediaEntry {
  const data = encodeUtf8(text);
  return { name, size: data.byteLength, data: () => data };
}

function first<T>(items: readonly T[], what: string): T {
  const [item] = items;
  if (item === undefined) {
    throw new Error(`Expected a ${what}`);
  }
  return item;
}

describe('dumpPackage (docs/format/dump.md)', () => {
  it('matches the golden dump of the shared model fixture', () => {
    expect(dumpPackage(createTestPackage())).toBe(GOLDEN);
  });

  it('ends with a single newline and uses two-space indentation', () => {
    const text = dumpPackage(createTestPackage());
    expect(text.endsWith('\n')).toBe(true);
    expect(text.endsWith('\n\n')).toBe(false);
    expect(text.split('\n')[1]).toBe('  "format": "siqraft-dump/1",');
  });

  it('normalizes CRLF and lone CR to LF in every string', () => {
    const base = createTestPackage();
    const pkg: Package = {
      ...base,
      name: 'a\r\nb',
      tags: ['c\r\nd', 'e\rf'],
      info: { ...base.info, comments: 'x\r\ny', showmanComments: 'z\rw' },
    };
    const text = dumpPackage(pkg);
    const dump = JSON.parse(text) as {
      package: {
        name: string;
        tags: string[];
        info: { comments: string; showmanComments: string };
      };
    };
    expect(text).not.toContain('\\r');
    expect(dump.package.name).toBe('a\nb');
    expect(dump.package.tags).toEqual(['c\nd', 'e\nf']);
    expect(dump.package.info.comments).toBe('x\ny');
    expect(dump.package.info.showmanComments).toBe('z\nw');
  });

  it('sorts media by ordinal name and writes upper-case SHA-256 with the byte size', () => {
    const base = createTestPackage();
    const pkg: Package = {
      ...base,
      media: {
        ...base.media,
        Images: [media('b.png', 'bee'), media('B.png', 'upper'), media('а.png', 'cyrillic')],
      },
    };
    const dump = JSON.parse(dumpPackage(pkg)) as {
      media: { Images: { name: string; sha256: string; size: number }[] };
    };
    expect(dump.media.Images.map((entry) => entry.name)).toEqual(['B.png', 'b.png', 'а.png']);
    expect(dump.media.Images.map((entry) => entry.size)).toEqual([5, 3, 8]);
    for (const entry of dump.media.Images) {
      expect(entry.sha256).toMatch(/^[0-9A-F]{64}$/);
    }
  });

  it('floors fractional milliseconds', () => {
    const base = createTestPackage();
    const round = first(base.rounds, 'round');
    const theme = first(round.themes, 'theme');
    const question = first(theme.questions, 'question');
    const item = {
      type: 'text',
      value: 'x',
      isRef: false,
      placement: 'screen',
      durationMs: 12.75,
      waitForFinish: true,
    };
    const pkg: Package = {
      ...base,
      rounds: [
        {
          ...round,
          themes: [
            {
              ...theme,
              questions: [
                {
                  ...question,
                  params: [{ name: 'question', isRef: false, kind: 'content', items: [item] }],
                },
                ...theme.questions.slice(1),
              ],
            },
            ...round.themes.slice(1),
          ],
        },
        ...base.rounds.slice(1),
      ],
    };
    const dump = JSON.parse(dumpPackage(pkg)) as {
      package: {
        rounds: { themes: { questions: { params: { items?: { durationMs: number }[] }[] }[] }[] }[];
      };
    };
    expect(dump.package.rounds[0]?.themes[0]?.questions[0]?.params[0]?.items?.[0]?.durationMs).toBe(
      12,
    );
  });
});
