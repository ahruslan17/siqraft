import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { MEDIA_CATEGORIES, readSiq, sha256Hex, writePackage } from '../container/index.js';
import { dumpPackage } from '../dump/index.js';
import { Doc } from '../ops/doc.js';
import { coreRegistry } from '../ops/registry.js';
import { createOpContext } from '../ops/test-utils.js';
import type { Package } from '../model/types.js';
import { readPackage } from '../xml/index.js';
import { childElements, firstChild, parseXml } from '../xml/tree.js';
import { arbPackage, invalidOpCallFromChoice, opCallFromChoice } from './arbitrary.js';

const NUM_RUNS = 50;

/** Model content without in-memory node ids (INV-F2 compares "with precision to id"). */
function contentModel(pkg: Package): unknown {
  return {
    name: pkg.name,
    version: pkg.version,
    packageId: pkg.packageId,
    restriction: pkg.restriction,
    date: pkg.date,
    publisher: pkg.publisher,
    contactUri: pkg.contactUri,
    difficulty: pkg.difficulty,
    logo: pkg.logo,
    language: pkg.language,
    tags: pkg.tags,
    global: pkg.global,
    info: pkg.info,
    rounds: pkg.rounds.map((round) => ({
      name: round.name,
      type: round.type,
      info: round.info,
      themes: round.themes.map((theme) => ({
        name: theme.name,
        info: theme.info,
        questions: theme.questions.map((question) => ({
          price: question.price,
          type: question.type,
          info: question.info,
          script: question.script,
          params: question.params,
          right: question.right,
          wrong: question.wrong,
        })),
      })),
    })),
  };
}

/**
 * The writer sorts ZIP entries, so read-back media order follows the escaped
 * entry name. Media is a set; compare it after sorting by the model name.
 */
function comparable(pkg: Package): unknown {
  return {
    content: contentModel(pkg),
    quality: pkg.quality,
    media: Object.fromEntries(
      MEDIA_CATEGORIES.map((category) => [
        category,
        [...pkg.media[category]]
          .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
          .map((entry) => ({
            name: entry.name,
            size: entry.size,
            bytes: [...entry.data()],
          })),
      ]),
    ),
    unknownEntries: pkg.unknownEntries.map((entry) => ({
      name: entry.name,
      method: entry.method,
      crc32: entry.crc32,
      size: entry.size,
      compressed: [...entry.compressed],
    })),
  };
}

/** `<files>` rows recomputed independently from the model's media bytes. */
function expectedFileHashes(pkg: Package): { key: string; sha256: string }[] {
  const rows: { key: string; sha256: string }[] = [];
  for (const category of MEDIA_CATEGORIES) {
    for (const entry of pkg.media[category]) {
      rows.push({ key: `${category}/${entry.name}`, sha256: sha256Hex(entry.data()) });
    }
  }
  return rows.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
}

function writtenFileHashes(pkg: Package): { key: string; sha256: string }[] {
  const root = parseXml(readSiq(writePackage(pkg)).contentXml);
  const files = firstChild(root, 'files');
  return childElements(files ?? root, 'file').map((file) => ({
    key: file.attributes.get('name') ?? '',
    sha256: file.attributes.get('hash') ?? '',
  }));
}

describe('package properties (INV-F2, INV-F9, INV-F12)', () => {
  it('INV-F2: read(write(p)) equals p without in-memory ids', () => {
    fc.assert(
      fc.property(arbPackage(), (pkg) => {
        const read = readPackage(writePackage(pkg)).package;
        expect(comparable(read)).toEqual(comparable(pkg));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('INV-F9: writePackage is deterministic', () => {
    fc.assert(
      fc.property(arbPackage(), (pkg) => {
        expect(writePackage(pkg)).toEqual(writePackage(pkg));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('dump escapes non-BMP characters as surrogate pairs (oracle byte format)', () => {
    fc.assert(
      fc.property(
        arbPackage().map((pkg) => ({ ...pkg, name: `${pkg.name}🙂` })),
        (pkg) => {
          expect(/[\u{10000}-\u{10ffff}]/u.test(dumpPackage(pkg))).toBe(false);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('INV-F12: <files> hashes match an independent recomputation', () => {
    fc.assert(
      fc.property(arbPackage(), (pkg) => {
        expect(writtenFileHashes(pkg)).toEqual(expectedFileHashes(pkg));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('ops properties on generated packages (INV-M2, INV-M3)', () => {
  it('INV-M3: random valid chains undo to the source and redo to the final state', () => {
    fc.assert(
      fc.property(arbPackage(), fc.array(fc.nat(), { maxLength: 12 }), (initial, choices) => {
        const ctx = createOpContext();
        const doc = new Doc(initial, coreRegistry, ctx);

        for (const choice of choices) {
          const call = opCallFromChoice(doc.pkg, choice);
          const before = doc.pkg;
          const result = doc.apply(call, { author: 'user' });
          const restored = coreRegistry.apply(result.pkg, result.inverse, ctx).pkg;
          // Media entries carry a `data()` closure; compare bytes, not identity.
          expect(comparable(restored)).toEqual(comparable(before));
        }

        const finalPkg = doc.pkg;
        while (doc.entries().length > 0) {
          expect(doc.undo()).toBeDefined();
        }
        expect(comparable(doc.pkg)).toEqual(comparable(initial));

        for (let index = 0; index < choices.length; index += 1) {
          expect(doc.redo()).toBeDefined();
        }
        expect(comparable(doc.pkg)).toEqual(comparable(finalPkg));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('INV-M2: failed calls leave the model and the journal untouched', () => {
    fc.assert(
      fc.property(
        arbPackage(),
        fc.array(fc.nat(), { minLength: 1, maxLength: 5 }),
        (pkg, choices) => {
          const doc = new Doc(pkg, coreRegistry, createOpContext());

          for (const choice of choices) {
            const call = invalidOpCallFromChoice(doc.pkg, choice);
            const before = doc.pkg;
            const journalLength = doc.entries().length;
            const seq = doc.seq;

            expect(() => doc.apply(call, { author: 'user' })).toThrow();
            expect(doc.pkg).toBe(before);
            expect(doc.entries().length).toBe(journalLength);
            expect(doc.seq).toBe(seq);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
