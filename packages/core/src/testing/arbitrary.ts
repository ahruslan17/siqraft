import fc from 'fast-check';

import { MEDIA_CATEGORIES, type MediaCategory } from '../container/types.js';
import { createIdGenerator } from '../model/ids.js';
import type {
  ContentItem,
  GlobalAuthor,
  GlobalSource,
  Info,
  MediaEntry,
  Package,
  Param,
  Question,
  Round,
  Step,
  Theme,
} from '../model/types.js';
import { PLACEMENTS, QUESTION_TYPES, ROUND_TYPES } from '../model/types.js';
import type { OpCall } from '../ops/types.js';

/**
 * fast-check arbitraries for C13. The generator targets the model constraints
 * that `writePackage`/`readPackage` require for a lossless round trip:
 *
 * - question `right` always has an answer (the reader synthesizes one);
 * - `params` are never empty containers (a self-closing `<param />` is dropped
 *   by the reader), and script steps use the default `showContent` type so the
 *   pinned SIPackages `Step.ReadXml` defect (content-xml.md §13) is not hit;
 * - `difficulty` stays positive, because `0` is not written to XML;
 * - media names avoid `%`, `/`, `\` and control characters (validator errors)
 *   but keep spaces, parentheses, brackets, `#`, `+` and Cyrillic.
 *
 * Media order is not part of the model: the writer sorts ZIP entries, so two
 * media sets equal up to order must be compared after sorting by name.
 */

/** Cyrillic, XML metacharacters, quotes, line breaks and emoji (C13.md item 1). */
const TEXT_CHARS = [
  ' ',
  '(',
  ')',
  '[',
  ']',
  '#',
  '+',
  '&',
  '<',
  '>',
  '"',
  "'",
  '\n',
  '—',
  '…',
  'а',
  'б',
  'Ж',
  'я',
  'ё',
  'Ё',
  '🙂',
  '🎲',
] as const;

/** The "dangerous" file-name alphabet from C13.md, plus a valid extension. */
const FILE_CHARS = [
  ' ',
  '(',
  ')',
  '[',
  ']',
  '#',
  '+',
  '_',
  '-',
  'a',
  'b',
  'z',
  'А',
  'я',
  'Ё',
  'ё',
] as const;

const MEDIA_TYPE_BY_CATEGORY: Readonly<Record<MediaCategory, string>> = {
  Images: 'image',
  Audio: 'audio',
  Video: 'video',
  Html: 'html',
};

const MEDIA_EXTENSION_BY_CATEGORY: Readonly<Record<MediaCategory, string>> = {
  Images: '.png',
  Audio: '.mp3',
  Video: '.mp4',
  Html: '.html',
};

const SELECTION_MODES = ['any', 'highest', 'allPossible', 'exceptCurrent'] as const;
const STAKE_VISIBILITIES = ['visible', 'hidden'] as const;
const ANSWER_TYPES = ['none', 'number', 'point', 'select'] as const;

const arbDangerousChar = fc.constantFrom(...TEXT_CHARS);

function arbText(options: { minLength?: number; maxLength?: number } = {}): fc.Arbitrary<string> {
  return fc
    .array(arbDangerousChar, {
      minLength: options.minLength ?? 0,
      maxLength: options.maxLength ?? 12,
    })
    .map((chars) => chars.join(''));
}

interface InfoSpec {
  readonly authors: readonly string[];
  readonly sources: readonly string[];
  readonly comments: string;
  readonly showmanComments: string;
}

const arbInfo: fc.Arbitrary<InfoSpec> = fc.record({
  authors: fc.array(arbText({ maxLength: 6 }), { maxLength: 2 }),
  sources: fc.array(arbText({ maxLength: 6 }), { maxLength: 2 }),
  comments: arbText({ maxLength: 10 }),
  showmanComments: arbText({ maxLength: 10 }),
});

interface ItemSpec {
  readonly useMedia: boolean;
  readonly text: string;
  readonly category: MediaCategory;
  readonly mediaIndex: number;
  readonly placement: string;
  readonly durationMs: number;
  readonly waitForFinish: boolean;
}

const arbItemSpec: fc.Arbitrary<ItemSpec> = fc.record({
  useMedia: fc.boolean(),
  text: arbText({ maxLength: 10 }),
  category: fc.constantFrom(...MEDIA_CATEGORIES),
  mediaIndex: fc.nat({ max: 1 }),
  placement: fc.constantFrom(...PLACEMENTS),
  durationMs: fc.integer({ min: 0, max: 3_000 }),
  waitForFinish: fc.boolean(),
});

interface QuestionSpec {
  readonly type: string;
  readonly price: number;
  readonly info: InfoSpec;
  readonly text: string;
  readonly contentItems: readonly ItemSpec[];
  readonly secretTheme: string;
  readonly priceSet: { readonly minimum: number; readonly maximum: number; readonly step: number };
  readonly selectionMode: string;
  readonly stakeVisibility: string;
  readonly completionMode: string;
  readonly answerType: string;
  readonly answerOptions: readonly [string, string];
  readonly hasScript: boolean;
  readonly right: readonly string[];
  readonly wrong: readonly string[];
}

const arbNumberSet = fc
  .record({
    left: fc.integer({ min: 0, max: 1_000 }),
    right: fc.integer({ min: 0, max: 1_000 }),
    step: fc.integer({ min: 0, max: 50 }),
  })
  .map(({ left, right, step }) => ({
    minimum: Math.min(left, right),
    maximum: Math.max(left, right),
    step,
  }));

const arbAnswerOptions = fc
  .tuple(arbText({ minLength: 1, maxLength: 5 }), arbText({ minLength: 1, maxLength: 5 }))
  .map(([first, second]) => [first, second] as const);

const arbQuestionSpec: fc.Arbitrary<QuestionSpec> = fc.record({
  type: fc.constantFrom(...QUESTION_TYPES),
  price: fc.integer({ min: 0, max: 1_000 }),
  info: arbInfo,
  text: arbText({ maxLength: 12 }),
  contentItems: fc.array(arbItemSpec, { minLength: 1, maxLength: 3 }),
  secretTheme: arbText({ minLength: 1, maxLength: 8 }),
  priceSet: arbNumberSet,
  selectionMode: fc.constantFrom(...SELECTION_MODES),
  stakeVisibility: fc.constantFrom(...STAKE_VISIBILITIES),
  completionMode: fc.constant('firstCorrect'),
  answerType: fc.constantFrom(...ANSWER_TYPES),
  answerOptions: arbAnswerOptions,
  hasScript: fc.boolean(),
  right: fc.array(arbText({ minLength: 1, maxLength: 8 }), { minLength: 1, maxLength: 2 }),
  wrong: fc.array(arbText({ maxLength: 8 }), { maxLength: 2 }),
});

interface ThemeSpec {
  readonly name: string;
  readonly info: InfoSpec;
  readonly questions: readonly QuestionSpec[];
}

const arbThemeSpec: fc.Arbitrary<ThemeSpec> = fc.record({
  name: arbText({ maxLength: 10 }),
  info: arbInfo,
  questions: fc.array(arbQuestionSpec, { minLength: 1, maxLength: 5 }),
});

interface RoundSpec {
  readonly name: string;
  readonly info: InfoSpec;
  readonly themes: readonly ThemeSpec[];
}

const arbRoundSpec: fc.Arbitrary<RoundSpec> = fc.record({
  name: arbText({ maxLength: 10 }),
  info: arbInfo,
  themes: fc.array(arbThemeSpec, { minLength: 1, maxLength: 4 }),
});

interface MediaSpecEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
}

function arbMediaName(category: MediaCategory): fc.Arbitrary<string> {
  return fc
    .array(fc.constantFrom(...FILE_CHARS), { minLength: 1, maxLength: 10 })
    .map((chars) => `${chars.join('')}${MEDIA_EXTENSION_BY_CATEGORY[category]}`);
}

function arbMediaList(category: MediaCategory): fc.Arbitrary<readonly MediaSpecEntry[]> {
  return fc.uniqueArray(
    fc.record({
      name: arbMediaName(category),
      bytes: fc.uint8Array({ minLength: 0, maxLength: 24 }),
    }),
    { minLength: 1, maxLength: 2, selector: (entry) => entry.name },
  );
}

interface GlobalAuthorSpec {
  readonly id: string;
  readonly name: string;
  readonly secondName: string;
  readonly surname: string;
  readonly country: string;
  readonly city: string;
}

const arbGlobalAuthor: fc.Arbitrary<GlobalAuthorSpec> = fc.record({
  id: arbText({ maxLength: 6 }),
  name: arbText({ maxLength: 6 }),
  secondName: arbText({ maxLength: 6 }),
  surname: arbText({ maxLength: 6 }),
  country: arbText({ maxLength: 6 }),
  city: arbText({ maxLength: 6 }),
});

interface GlobalSourceSpec {
  readonly id: string;
  readonly author: string;
  readonly title: string;
  readonly year: number;
  readonly publish: string;
  readonly city: string;
}

const arbGlobalSource: fc.Arbitrary<GlobalSourceSpec> = fc.record({
  id: arbText({ maxLength: 6 }),
  author: arbText({ maxLength: 6 }),
  title: arbText({ maxLength: 6 }),
  year: fc.integer({ min: 0, max: 2_100 }),
  publish: arbText({ maxLength: 6 }),
  city: arbText({ maxLength: 6 }),
});

type Defect = 'unsupportedType' | 'finalThemeUnplayable' | null;

interface PackageSpec {
  readonly name: string;
  readonly packageId: string;
  readonly restriction: string;
  readonly date: string;
  readonly publisher: string;
  readonly contactUri: string;
  readonly difficulty: number;
  readonly language: string;
  readonly tags: readonly string[];
  readonly info: InfoSpec;
  readonly globalAuthors: readonly GlobalAuthorSpec[];
  readonly globalSources: readonly GlobalSourceSpec[];
  readonly rounds: readonly RoundSpec[];
  readonly finalLast: boolean;
  readonly quality: boolean;
  readonly logo: 'none' | 'image' | 'url';
  readonly logoImageIndex: number;
  readonly defect: Defect;
  readonly media: Readonly<Record<MediaCategory, readonly MediaSpecEntry[]>>;
}

export interface ArbPackageOptions {
  /**
   * Maximum number of rounds, clamped to 1..3 (C13.md: 1-3 rounds). The
   * default 3 keeps the full documented range.
   */
  readonly size?: number;
}

/**
 * Arbitrary package with 1-3 rounds, a sometimes-final last round, 1-4 themes
 * and 1-5 questions per theme, every v5 question type with its required
 * parameters, dangerous text, and small media files in all four categories.
 *
 * About one package in ten carries a deliberate validator error so the
 * INV-G2 property also exercises its "invalid → skip" branch.
 */
export function arbPackage(options: ArbPackageOptions = {}): fc.Arbitrary<Package> {
  const maxRounds = Math.min(3, Math.max(1, Math.trunc(options.size ?? 3)));

  const arbSpec: fc.Arbitrary<PackageSpec> = fc.record({
    name: arbText({ maxLength: 10 }),
    packageId: arbText({ maxLength: 10 }),
    restriction: arbText({ maxLength: 8 }),
    date: arbText({ maxLength: 8 }),
    publisher: arbText({ maxLength: 8 }),
    contactUri: arbText({ maxLength: 8 }),
    difficulty: fc.integer({ min: 1, max: 10 }),
    language: arbText({ maxLength: 8 }),
    tags: fc.array(arbText({ maxLength: 6 }), { maxLength: 2 }),
    info: arbInfo,
    globalAuthors: fc.array(arbGlobalAuthor, { maxLength: 2 }),
    globalSources: fc.array(arbGlobalSource, { maxLength: 2 }),
    rounds: fc.array(arbRoundSpec, { minLength: 1, maxLength: maxRounds }),
    finalLast: fc.boolean(),
    quality: fc.boolean(),
    logo: fc.constantFrom('none', 'image', 'url'),
    logoImageIndex: fc.nat({ max: 1 }),
    defect: fc
      .tuple(fc.nat({ max: 9 }), fc.boolean())
      .map(([chance, alternate]) =>
        chance === 0 ? (alternate ? 'finalThemeUnplayable' : 'unsupportedType') : null,
      ),
    media: fc.record({
      Images: arbMediaList('Images'),
      Audio: arbMediaList('Audio'),
      Video: arbMediaList('Video'),
      Html: arbMediaList('Html'),
    }),
  });

  return arbSpec.map(buildPackage);
}

function buildInfo(spec: InfoSpec): Info {
  return {
    authors: [...spec.authors],
    sources: [...spec.sources],
    comments: spec.comments,
    showmanComments: spec.showmanComments,
  };
}

function textItem(value: string): ContentItem {
  return {
    type: 'text',
    value,
    isRef: false,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}

function simpleParam(name: string, value: string): Param {
  return { name, isRef: false, kind: 'simple', value };
}

function buildMediaEntry(spec: MediaSpecEntry): MediaEntry {
  return { name: spec.name, size: spec.bytes.byteLength, data: () => spec.bytes };
}

function buildMedia(
  spec: Readonly<Record<MediaCategory, readonly MediaSpecEntry[]>>,
): Record<MediaCategory, MediaEntry[]> {
  return {
    Images: spec.Images.map(buildMediaEntry),
    Audio: spec.Audio.map(buildMediaEntry),
    Video: spec.Video.map(buildMediaEntry),
    Html: spec.Html.map(buildMediaEntry),
  };
}

function buildItem(
  spec: ItemSpec,
  media: Readonly<Record<MediaCategory, MediaEntry[]>>,
): ContentItem {
  if (spec.useMedia) {
    const entries = media[spec.category];
    const entry = entries[spec.mediaIndex % entries.length];
    if (entry !== undefined) {
      return {
        type: MEDIA_TYPE_BY_CATEGORY[spec.category],
        value: entry.name,
        isRef: true,
        placement: spec.placement,
        durationMs: spec.durationMs,
        waitForFinish: spec.waitForFinish,
      };
    }
  }

  return {
    type: 'text',
    value: spec.text,
    isRef: false,
    placement: spec.placement,
    durationMs: spec.durationMs,
    waitForFinish: spec.waitForFinish,
  };
}

function buildScript(spec: QuestionSpec): readonly Step[] | null {
  if (!spec.hasScript || spec.type !== '') {
    return null;
  }
  return [
    {
      type: 'showContent',
      params: [{ name: 'content', isRef: false, kind: 'content', items: [textItem(spec.text)] }],
    },
  ];
}

function buildParams(
  spec: QuestionSpec,
  media: Readonly<Record<MediaCategory, MediaEntry[]>>,
): Param[] {
  const params: Param[] = [];

  switch (spec.type) {
    case 'secret':
    case 'secretPublicPrice':
      params.push(simpleParam('theme', spec.secretTheme));
      params.push({
        name: 'price',
        isRef: false,
        kind: 'numberSet',
        minimum: spec.priceSet.minimum,
        maximum: spec.priceSet.maximum,
        step: spec.priceSet.step,
      });
      params.push(simpleParam('selectionMode', spec.selectionMode));
      break;
    case 'secretNoQuestion':
      params.push({
        name: 'price',
        isRef: false,
        kind: 'numberSet',
        minimum: spec.priceSet.minimum,
        maximum: spec.priceSet.maximum,
        step: spec.priceSet.step,
      });
      params.push(simpleParam('selectionMode', spec.selectionMode));
      break;
    case 'stake':
    case 'stakeAll':
      params.push(simpleParam('stakeVisibility', spec.stakeVisibility));
      break;
    case 'forAll':
      params.push(simpleParam('completionMode', spec.completionMode));
      break;
    default:
      break;
  }

  params.push({
    name: 'question',
    isRef: false,
    kind: 'content',
    items: spec.contentItems.map((item) => buildItem(item, media)),
  });

  if (spec.answerType === 'select') {
    params.push(simpleParam('answerType', 'select'));
    params.push({
      name: 'answerOptions',
      isRef: false,
      kind: 'group',
      params: [
        { name: 'A', isRef: false, kind: 'content', items: [textItem(spec.answerOptions[0])] },
        { name: 'B', isRef: false, kind: 'content', items: [textItem(spec.answerOptions[1])] },
      ],
    });
  } else if (spec.answerType === 'number' || spec.answerType === 'point') {
    params.push(simpleParam('answerType', spec.answerType));
    params.push(simpleParam('answerDeviation', String(spec.priceSet.step % 5)));
  }

  return params;
}

function buildQuestion(
  spec: QuestionSpec,
  media: Readonly<Record<MediaCategory, MediaEntry[]>>,
  price: number,
  type: string,
  newId: () => string,
): Question {
  const params = buildParams(spec, media);

  return {
    id: newId(),
    price,
    type,
    info: buildInfo(spec.info),
    script: type === '' ? buildScript(spec) : null,
    params,
    right: [...spec.right],
    wrong: [...spec.wrong],
  };
}

function buildTheme(
  spec: ThemeSpec,
  media: Readonly<Record<MediaCategory, MediaEntry[]>>,
  roundType: string,
  names: { forceEmpty: boolean },
  newId: () => string,
): Theme {
  // A final theme with an empty name is a validator error (game-rules.md §8);
  // only the deliberate defect may produce one.
  const finalFallbackName = roundType === 'final' && spec.name === '' ? 'Final theme' : spec.name;
  return {
    id: newId(),
    name: names.forceEmpty ? '' : finalFallbackName,
    info: buildInfo(spec.info),
    questions: spec.questions.map((question) =>
      buildQuestion(
        question,
        media,
        roundType === 'final' ? 0 : question.price,
        question.type,
        newId,
      ),
    ),
  };
}

function buildRound(
  spec: RoundSpec,
  media: Readonly<Record<MediaCategory, MediaEntry[]>>,
  type: string,
  forceEmptyThemeName: boolean,
  newId: () => string,
): Round {
  const themes = spec.themes.map((theme, index) =>
    buildTheme(theme, media, type, { forceEmpty: forceEmptyThemeName && index === 0 }, newId),
  );
  return {
    id: newId(),
    name: spec.name,
    type,
    info: buildInfo(spec.info),
    themes,
  };
}

function buildPackage(spec: PackageSpec): Package {
  const newId = createIdGenerator();
  const media = buildMedia(spec.media);
  const lastIndex = spec.rounds.length - 1;

  const rounds = spec.rounds.map((roundSpec, index) => {
    const isLast = index === lastIndex;
    const type =
      isLast && (spec.finalLast || spec.defect === 'finalThemeUnplayable') ? 'final' : 'standart';
    const forceEmptyThemeName = isLast && spec.defect === 'finalThemeUnplayable';
    return buildRound(roundSpec, media, type, forceEmptyThemeName, newId);
  });

  const logo =
    spec.logo === 'image' && media.Images.length > 0
      ? `@${media.Images[spec.logoImageIndex % media.Images.length]?.name ?? ''}`
      : spec.logo === 'url' && !spec.quality
        ? 'https://example.test/logo.png'
        : '';

  const pkg: Package = {
    id: newId(),
    name: spec.name,
    version: 5,
    packageId: spec.packageId,
    restriction: spec.restriction,
    date: spec.date,
    publisher: spec.publisher,
    contactUri: spec.contactUri,
    difficulty: spec.difficulty,
    logo,
    language: spec.language,
    tags: [...spec.tags],
    global: {
      authors: spec.globalAuthors.map(toGlobalAuthor),
      sources: spec.globalSources.map(toGlobalSource),
    },
    info: buildInfo(spec.info),
    rounds,
    quality: spec.quality,
    media,
    unknownEntries: [],
  };

  return spec.defect === 'unsupportedType' ? withUnsupportedQuestion(pkg) : pkg;
}

function toGlobalAuthor(spec: GlobalAuthorSpec): GlobalAuthor {
  return {
    id: spec.id,
    name: spec.name,
    secondName: spec.secondName,
    surname: spec.surname,
    country: spec.country,
    city: spec.city,
  };
}

function toGlobalSource(spec: GlobalSourceSpec): GlobalSource {
  return {
    id: spec.id,
    author: spec.author,
    title: spec.title,
    year: spec.year,
    publish: spec.publish,
    city: spec.city,
  };
}

/** Makes the first question a script-less custom type: a validator error. */
function withUnsupportedQuestion(pkg: Package): Package {
  const rounds = pkg.rounds.map((round, roundIndex) => {
    if (roundIndex !== 0) {
      return round;
    }
    return {
      ...round,
      themes: round.themes.map((theme, themeIndex) => {
        if (themeIndex !== 0 || theme.questions.length === 0) {
          return theme;
        }
        const [first, ...rest] = theme.questions;
        if (first === undefined) {
          return theme;
        }
        return { ...theme, questions: [{ ...first, type: 'custom', script: null }, ...rest] };
      }),
    };
  });
  return { ...pkg, rounds };
}

interface QuestionEntry {
  readonly round: Round;
  readonly theme: Theme;
  readonly question: Question;
}

function allQuestions(pkg: Package): QuestionEntry[] {
  const entries: QuestionEntry[] = [];
  for (const round of pkg.rounds) {
    for (const theme of round.themes) {
      for (const question of theme.questions) {
        entries.push({ round, theme, question });
      }
    }
  }
  return entries;
}

interface ThemeEntry {
  readonly round: Round;
  readonly theme: Theme;
}

function allThemes(pkg: Package): ThemeEntry[] {
  const entries: ThemeEntry[] = [];
  for (const round of pkg.rounds) {
    for (const theme of round.themes) {
      entries.push({ round, theme });
    }
  }
  return entries;
}

interface TextTarget {
  readonly question: Question;
  readonly param: 'question' | 'answer';
  readonly index: number;
}

function textTargets(pkg: Package): TextTarget[] {
  const targets: TextTarget[] = [];
  for (const { question } of allQuestions(pkg)) {
    for (const param of question.params) {
      if (param.kind !== 'content') {
        continue;
      }
      if (param.name !== 'question' && param.name !== 'answer') {
        continue;
      }
      const index = param.items.findIndex((item) => item.type === 'text');
      if (index >= 0) {
        targets.push({ question, param: param.name, index });
      }
    }
  }
  return targets;
}

/** Small deterministic PRNG: one `choice` drives one complete operation. */
interface Random {
  int(maxInclusive: number): number;
  bool(): boolean;
  text(maxLength: number): string;
}

function makeRandom(seed: number): Random {
  let state = seed >>> 0 || 0x9e37_79b9;
  const next = (): number => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state;
  };
  const int = (maxInclusive: number): number =>
    maxInclusive <= 0 ? 0 : next() % (maxInclusive + 1);

  return {
    int,
    bool: () => int(1) === 1,
    text: (maxLength) => {
      const length = int(maxLength);
      let value = '';
      for (let index = 0; index < length; index += 1) {
        value += TEXT_CHARS[int(TEXT_CHARS.length - 1)] ?? '';
      }
      return value;
    },
  };
}

function pick<T>(items: readonly T[], random: Random): T {
  const item = items[random.int(items.length - 1)];
  if (item === undefined) {
    throw new Error('Cannot pick from an empty list');
  }
  return item;
}

function randomBytes(random: Random): Uint8Array {
  const length = random.int(16);
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) {
    bytes[index] = random.int(255);
  }
  return bytes;
}

function numberSetFromRandom(random: Random): {
  minimum: number;
  maximum: number;
  step: number;
} {
  const left = random.int(1_000);
  const right = random.int(1_000);
  return {
    minimum: Math.min(left, right),
    maximum: Math.max(left, right),
    step: random.int(50),
  };
}

function infoPatchFromRandom(random: Random): Record<string, string | readonly string[]> {
  const list = (max: number): string[] =>
    Array.from({ length: random.int(max) }, () => random.text(6));
  return {
    authors: list(2),
    sources: list(2),
    comments: random.text(8),
    showmanComments: random.text(8),
  };
}

function globalAuthorsFromRandom(random: Random): GlobalAuthor[] {
  return Array.from({ length: random.int(2) }, () => ({
    id: random.text(6),
    name: random.text(6),
    secondName: random.text(6),
    surname: random.text(6),
    country: random.text(6),
    city: random.text(6),
  }));
}

function globalSourcesFromRandom(random: Random): GlobalSource[] {
  return Array.from({ length: random.int(2) }, () => ({
    id: random.text(6),
    author: random.text(6),
    title: random.text(6),
    year: random.int(2_100),
    publish: random.text(6),
    city: random.text(6),
  }));
}

function logoFromRandom(pkg: Package, random: Random): string | null {
  const images = pkg.media.Images;
  if (images.length === 0) {
    return null;
  }
  const name = pick(images, random).name;
  switch (random.int(2)) {
    case 0:
      return null;
    case 1:
      return name;
    default:
      return `@${name}`;
  }
}

function contentItemInputFromRandom(pkg: Package, random: Random): Record<string, unknown> {
  const category = pick(MEDIA_CATEGORIES, random);
  const entries = pkg.media[category];
  if (entries.length > 0 && random.bool()) {
    const entry = pick(entries, random);
    return {
      type: MEDIA_TYPE_BY_CATEGORY[category],
      value: entry.name,
      placement: pick(PLACEMENTS, random),
      durationMs: random.int(1_000),
      waitForFinish: random.bool(),
    };
  }
  return { type: 'text', value: random.text(8) };
}

function contentItemsFromRandom(pkg: Package, random: Random): Record<string, unknown>[] {
  return Array.from({ length: random.int(3) }, () => contentItemInputFromRandom(pkg, random));
}

function answerTypeFromRandom(random: Random): Record<string, unknown> {
  switch (random.int(4)) {
    case 0:
      return { answerType: null };
    case 1:
      return { answerType: 'text' };
    case 2:
      return { answerType: random.bool() ? 'number' : 'point', deviation: random.int(10) };
    default: {
      const count = 2 + random.int(2);
      return {
        answerType: 'select',
        options: Array.from({ length: count }, () => `R${random.text(5)}`),
      };
    }
  }
}

/**
 * Deterministically derives one valid public operation from `pkg` and a seed.
 *
 * `arbOpCall` and the INV-M3 chain property share this function: the property
 * generates a list of seeds and replays them against the evolving model, which
 * keeps generation dependent on the current package without `fc.gen` (whose
 * value tracking exploded on package-sized arbitrary trees).
 */
export function opCallFromChoice(pkg: Package, choice: number): OpCall {
  const random = makeRandom(choice);
  const families: Array<() => OpCall> = [];
  const themes = allThemes(pkg);
  const questions = allQuestions(pkg);

  families.push(() => ({
    op: 'round.add',
    params: { name: random.text(8), type: pick(ROUND_TYPES, random) },
  }));
  families.push(() => ({ op: 'package.setQuality', params: { quality: random.bool() } }));
  families.push(() => ({
    op: 'media.add',
    params: {
      category: pick(MEDIA_CATEGORIES, random),
      name: random.text(8),
      data: randomBytes(random),
    },
  }));
  families.push(() => ({
    op: 'package.setGlobal',
    params: {
      authors: globalAuthorsFromRandom(random),
      sources: globalSourcesFromRandom(random),
    },
  }));
  families.push(() => ({
    op: 'package.setMeta',
    params: {
      name: random.text(8),
      packageId: random.text(8),
      restriction: random.text(8),
      date: random.text(8),
      publisher: random.text(8),
      contactUri: random.text(8),
      difficulty: random.int(10),
      language: random.text(8),
      tags: [random.text(6), random.text(6)],
      logo: logoFromRandom(pkg, random),
    },
  }));
  families.push(() => ({ op: 'package.setInfo', params: infoPatchFromRandom(random) }));
  families.push(() => ({
    op: 'batch',
    params: {
      ops: [
        { op: 'package.setQuality', params: { quality: random.bool() } },
        { op: 'package.setInfo', params: infoPatchFromRandom(random) },
      ],
    },
  }));

  if (pkg.rounds.length > 0) {
    const rounds = pkg.rounds;
    families.push(() => {
      const round = pick(rounds, random);
      return { op: 'round.rename', params: { round: { id: round.id }, name: random.text(8) } };
    });
    families.push(() => {
      const round = pick(rounds, random);
      return {
        op: 'round.setType',
        params: { round: { id: round.id }, type: pick(ROUND_TYPES, random) },
      };
    });
    families.push(() => {
      const round = pick(rounds, random);
      return {
        op: 'round.move',
        params: { round: { id: round.id }, toIndex: random.int(rounds.length - 1) },
      };
    });
    families.push(() => {
      const round = pick(rounds, random);
      return { op: 'round.remove', params: { round: { id: round.id } } };
    });
    families.push(() => {
      const round = pick(rounds, random);
      return {
        op: 'round.setInfo',
        params: { node: { id: round.id }, ...infoPatchFromRandom(random) },
      };
    });
    families.push(() => {
      const round = pick(rounds, random);
      return {
        op: 'theme.add',
        params: {
          round: { id: round.id },
          index: random.int(round.themes.length),
          name: random.text(8),
        },
      };
    });
    families.push(() => {
      const round = pick(rounds, random);
      return {
        op: 'batch',
        params: {
          ops: [
            { op: 'round.rename', params: { round: { id: round.id }, name: random.text(8) } },
            {
              op: 'round.setInfo',
              params: { node: { id: round.id }, ...infoPatchFromRandom(random) },
            },
          ],
        },
      };
    });
  }

  if (themes.length > 0) {
    families.push(() => {
      const { theme } = pick(themes, random);
      return { op: 'theme.rename', params: { theme: { id: theme.id }, name: random.text(8) } };
    });
    families.push(() => {
      const { theme } = pick(themes, random);
      return { op: 'theme.remove', params: { theme: { id: theme.id } } };
    });
    families.push(() => {
      const { theme } = pick(themes, random);
      return {
        op: 'theme.setInfo',
        params: { node: { id: theme.id }, ...infoPatchFromRandom(random) },
      };
    });
    families.push(() => {
      const { theme } = pick(themes, random);
      return {
        op: 'question.add',
        params: {
          theme: { id: theme.id },
          index: random.int(theme.questions.length),
          price: random.int(500),
          type: pick(QUESTION_TYPES, random),
          text: random.text(8),
          answers: [`R${random.text(6)}`],
        },
      };
    });
    if (pkg.rounds.length > 0) {
      families.push(() => {
        const source = pick(themes, random);
        const targetRound = pick(pkg.rounds, random);
        const sameRound = targetRound.id === source.round.id;
        const max = sameRound ? targetRound.themes.length - 1 : targetRound.themes.length;
        return {
          op: 'theme.move',
          params: {
            theme: { id: source.theme.id },
            toRound: { id: targetRound.id },
            toIndex: random.int(Math.max(0, max)),
          },
        };
      });
    }
  }

  if (questions.length > 0) {
    families.push(() => {
      const { question } = pick(questions, random);
      return {
        op: 'question.setPrice',
        params: { question: { id: question.id }, price: random.int(1_000) - 1 },
      };
    });
    families.push(() => {
      const { question } = pick(questions, random);
      return {
        op: 'question.setType',
        params: { question: { id: question.id }, type: pick(QUESTION_TYPES, random) },
      };
    });
    families.push(() => {
      const { question } = pick(questions, random);
      return { op: 'question.remove', params: { question: { id: question.id } } };
    });
    families.push(() => {
      const { question } = pick(questions, random);
      return {
        op: 'question.setInfo',
        params: { node: { id: question.id }, ...infoPatchFromRandom(random) },
      };
    });
    families.push(() => {
      const { question } = pick(questions, random);
      return {
        op: 'question.setAnswers',
        params: {
          question: { id: question.id },
          right: [`R${random.text(6)}`],
          wrong: Array.from({ length: random.int(2) }, () => random.text(6)),
        },
      };
    });
    families.push(() => {
      const { question } = pick(questions, random);
      return {
        op: 'question.setContent',
        params: { question: { id: question.id }, items: contentItemsFromRandom(pkg, random) },
      };
    });
    families.push(() => {
      const { question } = pick(questions, random);
      return {
        op: 'question.setAnswerContent',
        params: { question: { id: question.id }, items: contentItemsFromRandom(pkg, random) },
      };
    });
    families.push(() => {
      const { question } = pick(questions, random);
      return {
        op: 'question.setAnswerType',
        params: { question: { id: question.id }, ...answerTypeFromRandom(random) },
      };
    });

    if (themes.length > 0) {
      families.push(() => {
        const source = pick(questions, random);
        const target = pick(themes, random);
        const sameTheme = target.theme.id === source.theme.id;
        const max = sameTheme ? target.theme.questions.length - 1 : target.theme.questions.length;
        return {
          op: 'question.move',
          params: {
            question: { id: source.question.id },
            toTheme: { id: target.theme.id },
            toIndex: random.int(Math.max(0, max)),
          },
        };
      });
    }

    const targets = textTargets(pkg);
    if (targets.length > 0) {
      families.push(() => {
        const target = pick(targets, random);
        return {
          op: 'content.setText',
          params: {
            question: { id: target.question.id },
            param: target.param,
            index: target.index,
            text: random.text(8),
          },
        };
      });
    }

    for (const type of QUESTION_TYPES) {
      const matching = questions.filter((entry) => entry.question.type === type);
      if (matching.length === 0) {
        continue;
      }
      if (type === 'secret' || type === 'secretPublicPrice') {
        families.push(() => {
          const { question } = pick(matching, random);
          return {
            op: 'question.setTypeParams',
            params: {
              question: { id: question.id },
              theme: random.text(8),
              price: numberSetFromRandom(random),
              selectionMode: pick(SELECTION_MODES, random),
            },
          };
        });
      } else if (type === 'secretNoQuestion') {
        families.push(() => {
          const { question } = pick(matching, random);
          return {
            op: 'question.setTypeParams',
            params: {
              question: { id: question.id },
              price: numberSetFromRandom(random),
              selectionMode: pick(SELECTION_MODES, random),
            },
          };
        });
      } else if (type === 'forAll') {
        families.push(() => {
          const { question } = pick(matching, random);
          return {
            op: 'question.setTypeParams',
            params: { question: { id: question.id }, completionMode: 'firstCorrect' },
          };
        });
      } else if (type === 'stake' || type === 'stakeAll') {
        families.push(() => {
          const { question } = pick(matching, random);
          return {
            op: 'question.setTypeParams',
            params: {
              question: { id: question.id },
              stakeVisibility: pick(STAKE_VISIBILITIES, random),
            },
          };
        });
      }
    }
  }

  const mediaEntries = MEDIA_CATEGORIES.flatMap((category) =>
    pkg.media[category].map((entry) => ({ category, entry })),
  );
  if (mediaEntries.length > 0) {
    families.push(() => {
      const { category, entry } = pick(mediaEntries, random);
      return {
        op: 'media.rename',
        params: { category, name: entry.name, newName: random.text(8) },
      };
    });
    families.push(() => {
      const { category, entry } = pick(mediaEntries, random);
      return {
        op: 'media.remove',
        params: { category, name: entry.name, force: true },
      };
    });
  }

  return pick(families, random)();
}

/** Random valid public operation for `pkg`. */
export function arbOpCall(pkg: Package): fc.Arbitrary<OpCall> {
  return fc.nat().map((choice) => opCallFromChoice(pkg, choice));
}

/**
 * A call that is guaranteed to fail: unknown op, missing node, out-of-range
 * index, wrong params. Used by INV-M2 to prove that a failed call does not
 * change the model or the journal.
 */
export function invalidOpCallFromChoice(pkg: Package, choice: number): OpCall {
  const calls: OpCall[] = [
    { op: 'no.such.op', params: {} },
    { op: 'round.rename', params: { round: { id: 'missing' }, name: 'x' } },
    { op: 'theme.add', params: { round: { id: 'missing' }, name: 'x' } },
    { op: 'question.setPrice', params: { question: { id: 'missing' }, price: 1 } },
    { op: 'media.add', params: { category: 'Images', name: 'x.png' } },
    { op: 'package.setMeta', params: { difficulty: 99 } },
  ];

  const firstRound = pkg.rounds[0];
  if (firstRound !== undefined) {
    calls.push({
      op: 'round.move',
      params: { round: { id: firstRound.id }, toIndex: pkg.rounds.length + 10 },
    });
    calls.push({ op: 'theme.remove', params: { theme: { id: 'missing' } } });
  }

  return pick(calls, makeRandom(choice));
}
