import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { MEDIA_CATEGORIES } from '../container/index.js';
import type { ContentItem, Package } from '../model/types.js';
import { Doc } from '../ops/doc.js';
import { coreRegistry } from '../ops/registry.js';
import { createOpContext } from '../ops/test-utils.js';
import { arbPackage, opCallFromChoice } from './arbitrary.js';

/**
 * X03 regression. The C13 INV-M3 property failed on this fast-check
 * counterexample:
 *
 *   seed: -419899939
 *   path: "151:0:...:80:79:85:77:82:85:82:80"
 *
 * `media.remove { force: true }` deleted `Images/ .png` and left the package
 * logo pointing at it (`@ .png`), as documented for forced removal. The next
 * `package.setMeta { logo: null }` cleared the logo, but its inverse re-ran the
 * public logo validation, which rejected the now missing image. Undo therefore
 * threw `media.notFound`, even though the model was valid input for undo.
 *
 * The counterexample uses a space-only media name, but the defect is name
 * independent: the same sequence fails for `pic.png` too.
 */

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

function comparable(pkg: Package): unknown {
  return {
    content: contentModel(pkg),
    quality: pkg.quality,
    media: Object.fromEntries(
      MEDIA_CATEGORIES.map((category) => [
        category,
        [...pkg.media[category]]
          .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
          .map((entry) => ({ name: entry.name, size: entry.size, bytes: [...entry.data()] })),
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

const SEED = -419899939;
const PATH =
  '151:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:1:2:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:3:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:5:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:6:7:7:7:7:7:7:7:7:8:8:8:9:10:10:10:10:10:11:11:11:12:80:79:85:77:82:85:82:80';

describe('X03 regression: undo of package.setMeta restores the logo verbatim', () => {
  it('replays the fast-check counterexample deterministically', () => {
    fc.assert(
      fc.property(arbPackage(), fc.array(fc.nat(), { maxLength: 12 }), (initial, choices) => {
        const ctx = createOpContext();
        const doc = new Doc(initial, coreRegistry, ctx);

        for (const choice of choices) {
          const call = opCallFromChoice(doc.pkg, choice);
          const before = doc.pkg;
          const result = doc.apply(call, { author: 'user' });
          const restored = coreRegistry.apply(result.pkg, result.inverse, ctx).pkg;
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
      // Reproduce exactly the reported counterexample, not a random run.
      { seed: SEED, path: PATH, numRuns: 200 },
    );
  });

  it.each([' .png', 'pic.png'])(
    'a forced media removal may leave a dangling logo that setMeta can undo (%s)',
    (name) => {
      const question: ContentItem = {
        type: 'text',
        value: 'q',
        isRef: false,
        placement: 'screen',
        durationMs: 0,
        waitForFinish: true,
      };
      const pkg: Package = {
        id: 'n1',
        name: '',
        version: 5,
        packageId: '',
        restriction: '',
        date: '',
        publisher: '',
        contactUri: '',
        difficulty: 1,
        logo: `@${name}`,
        language: '',
        tags: [],
        global: { authors: [], sources: [] },
        info: { authors: [], sources: [], comments: '', showmanComments: '' },
        rounds: [
          {
            id: 'n2',
            name: '',
            type: 'standart',
            info: { authors: [], sources: [], comments: '', showmanComments: '' },
            themes: [
              {
                id: 'n3',
                name: 'Final theme',
                info: { authors: [], sources: [], comments: '', showmanComments: '' },
                questions: [
                  {
                    id: 'n4',
                    price: 100,
                    type: '',
                    info: { authors: [], sources: [], comments: '', showmanComments: '' },
                    script: null,
                    params: [
                      { name: 'question', isRef: false, kind: 'content', items: [question] },
                    ],
                    right: ['a'],
                    wrong: [],
                  },
                ],
              },
            ],
          },
        ],
        quality: false,
        media: {
          Images: [{ name, size: 1, data: () => new Uint8Array([1]) }],
          Audio: [],
          Video: [],
          Html: [],
        },
        unknownEntries: [],
      };

      const ctx = createOpContext();
      const doc = new Doc(pkg, coreRegistry, ctx);
      doc.apply(
        { op: 'media.remove', params: { category: 'Images', name, force: true } },
        { author: 'user' },
      );
      const clearLogo = doc.apply(
        { op: 'package.setMeta', params: { logo: null } },
        { author: 'user' },
      );
      expect(clearLogo.pkg.logo).toBe('');

      // Undo restores the dangling reference exactly: the model keeps it for
      // the validator (`media.missing`), it must not be re-validated here.
      expect(doc.undo()).toBeDefined();
      expect(doc.pkg.logo).toBe(`@${name}`);
      expect(doc.pkg.media.Images).toHaveLength(0);

      // Redo clears it again.
      expect(doc.redo()).toBeDefined();
      expect(doc.pkg.logo).toBe('');
    },
  );
});
