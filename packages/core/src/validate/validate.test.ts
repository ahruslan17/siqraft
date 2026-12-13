import { describe, expect, it } from 'vitest';

import type { MediaCategory } from '../container/index.js';
import type { ContentItem, Package } from '../model/index.js';
import { createTestPackage } from '../model/test-fixtures.js';
import { RULES, messagesEn, messagesRu, validate } from './index.js';
import type { Severity, ValidateOptions, ValidationCode } from './index.js';

type DeepMutable<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer U)[]
    ? DeepMutable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
      : T;

type Draft = DeepMutable<Package>;

const MB = 1024 * 1024;

function clonePackage(): Draft {
  const raw: unknown = JSON.parse(JSON.stringify(createTestPackage()));
  return raw as Draft;
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) {
    throw new Error(`Missing item at index ${index}`);
  }
  return item;
}

function firstRound(pkg: Draft): Draft['rounds'][number] {
  return at(pkg.rounds, 0);
}

function firstTheme(pkg: Draft): Draft['rounds'][number]['themes'][number] {
  return at(firstRound(pkg).themes, 0);
}

function firstQuestion(pkg: Draft) {
  return at(firstTheme(pkg).questions, 0);
}

type DraftQuestion = Draft['rounds'][number]['themes'][number]['questions'][number];
type DraftStep = NonNullable<DraftQuestion['script']>[number];

function steps(...types: string[]): DraftStep[] {
  return types.map((type) => ({ type, params: [] }));
}

/** The shared fixture has a scripted question with an `accept` step. */
function clearScripts(pkg: Draft): void {
  for (const round of pkg.rounds) {
    for (const theme of round.themes) {
      for (const question of theme.questions) {
        question.script = null;
      }
    }
  }
}

function finalTheme(pkg: Draft): Draft['rounds'][number]['themes'][number] {
  return at(at(pkg.rounds, 1).themes, 0);
}

function mediaItem(type: string, value: string, isRef = true): ContentItem {
  return {
    type,
    value,
    isRef,
    placement: type === 'audio' ? 'background' : 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}

function textOption(value: string): ContentItem {
  return mediaItem('text', value, false);
}

function addParamItem(pkg: Draft, name: 'question' | 'answer', item: ContentItem): void {
  const question = firstQuestion(pkg);
  const param = question.params.find((candidate) => candidate.name === name);
  if (param?.kind === 'content') {
    param.items.push(item);
    return;
  }
  question.params.push({ name, isRef: false, kind: 'content', items: [item] });
}

function addQuestionItem(pkg: Draft, item: ContentItem): void {
  addParamItem(pkg, 'question', item);
}

function addAnswerItem(pkg: Draft, item: ContentItem): void {
  addParamItem(pkg, 'answer', item);
}

function addMedia(pkg: Draft, category: MediaCategory, name: string, size = 1): void {
  pkg.media[category].push({ name, size, data: () => new Uint8Array() });
}

interface PositiveCase {
  readonly name: string;
  readonly code: ValidationCode;
  readonly severity: Severity;
  readonly mutate: (pkg: Draft) => void;
  /** Applied before the negative check when the fixture itself triggers the code. */
  readonly clean?: (pkg: Draft) => void;
  readonly options?: ValidateOptions;
}

const positiveCases: readonly PositiveCase[] = [
  {
    name: 'question.unsupportedType',
    code: 'question.unsupportedType',
    severity: 'error',
    mutate: (pkg) => {
      firstQuestion(pkg).type = 'auction';
    },
  },
  {
    name: 'media.missing',
    code: 'media.missing',
    severity: 'error',
    mutate: (pkg) => {
      addQuestionItem(pkg, mediaItem('image', 'missing.png'));
    },
  },
  {
    name: 'media.externalWithQuality',
    code: 'media.externalWithQuality',
    severity: 'error',
    mutate: (pkg) => {
      addQuestionItem(pkg, mediaItem('image', 'https://example.com/image.png', false));
    },
  },
  {
    name: 'media.badExtension with quality',
    code: 'media.badExtension',
    severity: 'error',
    mutate: (pkg) => {
      addMedia(pkg, 'Images', 'image.bmp');
    },
  },
  {
    name: 'media.badExtension without quality',
    code: 'media.badExtension',
    severity: 'warning',
    mutate: (pkg) => {
      pkg.quality = false;
      addMedia(pkg, 'Images', 'image.bmp');
    },
  },
  {
    name: 'media.tooLarge with quality',
    code: 'media.tooLarge',
    severity: 'error',
    mutate: (pkg) => {
      addMedia(pkg, 'Images', 'large.png', 2 * MB);
    },
  },
  {
    name: 'media.tooLarge without quality',
    code: 'media.tooLarge',
    severity: 'warning',
    mutate: (pkg) => {
      pkg.quality = false;
      addMedia(pkg, 'Images', 'large.png', 2 * MB);
    },
  },
  {
    name: 'package.tooLargeOnline',
    code: 'package.tooLargeOnline',
    severity: 'error',
    mutate: () => undefined,
    options: { packageBytes: 101 * MB },
  },
  {
    name: 'round.unknownType',
    code: 'round.unknownType',
    severity: 'error',
    mutate: (pkg) => {
      firstRound(pkg).type = 'table';
    },
  },
  {
    name: 'final.themeUnplayable',
    code: 'final.themeUnplayable',
    severity: 'error',
    mutate: (pkg) => {
      finalTheme(pkg).name = '';
    },
  },
  {
    name: 'final.extraQuestions',
    code: 'final.extraQuestions',
    severity: 'warning',
    mutate: (pkg) => {
      finalTheme(pkg).questions.push({ ...at(finalTheme(pkg).questions, 0) });
    },
  },
  {
    name: 'package.noPlayableQuestions',
    code: 'package.noPlayableQuestions',
    severity: 'error',
    mutate: (pkg) => {
      for (const round of pkg.rounds) {
        for (const theme of round.themes) {
          for (const question of theme.questions) {
            question.price = -1;
          }
        }
      }
    },
  },
  {
    name: 'question.emptySlot',
    code: 'question.emptySlot',
    severity: 'warning',
    mutate: (pkg) => {
      firstQuestion(pkg).price = -1;
    },
  },
  {
    name: 'question.nonPositivePrice',
    code: 'question.nonPositivePrice',
    severity: 'warning',
    mutate: (pkg) => {
      firstQuestion(pkg).price = 0;
    },
  },
  {
    name: 'question.noRightAnswer',
    code: 'question.noRightAnswer',
    severity: 'warning',
    mutate: (pkg) => {
      firstQuestion(pkg).right = ['', '  '];
    },
  },
  {
    name: 'answer.selectTooFewOptions',
    code: 'answer.selectTooFewOptions',
    severity: 'error',
    mutate: (pkg) => {
      const question = firstQuestion(pkg);
      question.params.push({ name: 'answerType', isRef: false, kind: 'simple', value: 'select' });
      question.params.push({
        name: 'answerOptions',
        isRef: false,
        kind: 'group',
        params: [{ name: '1', isRef: false, kind: 'content', items: [textOption('one')] }],
      });
    },
  },
  {
    name: 'answer.emptyContent',
    code: 'answer.emptyContent',
    severity: 'warning',
    mutate: (pkg) => {
      firstQuestion(pkg).params.push({ name: 'answer', isRef: false, kind: 'content', items: [] });
    },
  },
  {
    name: 'theme.empty',
    code: 'theme.empty',
    severity: 'warning',
    mutate: (pkg) => {
      at(firstRound(pkg).themes, 1).questions = [];
    },
  },
  {
    name: 'theme.duplicatePrice',
    code: 'theme.duplicatePrice',
    severity: 'warning',
    mutate: (pkg) => {
      at(firstTheme(pkg).questions, 1).price = 100;
    },
  },
  {
    name: 'limits.exceeded',
    code: 'limits.exceeded',
    severity: 'warning',
    mutate: (pkg) => {
      pkg.name = 'x'.repeat(351);
    },
  },
  {
    name: 'xml.badValue',
    code: 'xml.badValue',
    severity: 'warning',
    mutate: () => undefined,
    options: {
      xmlWarnings: [
        {
          code: 'xml.badValue',
          path: 'r1.t1.q1',
          field: '@price',
          message: 'Expected an integer, got "x"',
        },
      ],
    },
  },
  {
    name: 'package.unpackedTooLarge',
    code: 'package.unpackedTooLarge',
    severity: 'warning',
    mutate: (pkg) => {
      addMedia(pkg, 'Images', 'payload.png', 201 * MB);
    },
  },
  {
    name: 'media.duplicateEntry',
    code: 'media.duplicateEntry',
    severity: 'warning',
    mutate: () => undefined,
    options: { containerWarnings: [{ code: 'media.duplicateEntry', entry: 'Images/a.png' }] },
  },
  {
    name: 'entry.unsafeName',
    code: 'entry.unsafeName',
    severity: 'warning',
    mutate: () => undefined,
    options: { containerWarnings: [{ code: 'entry.unsafeName', entry: '../evil' }] },
  },
  {
    name: 'entry.nested',
    code: 'entry.nested',
    severity: 'warning',
    mutate: () => undefined,
    options: { containerWarnings: [{ code: 'entry.nested', entry: 'Images/sub/a.png' }] },
  },
  {
    name: 'media.unused',
    code: 'media.unused',
    severity: 'warning',
    mutate: (pkg) => {
      addMedia(pkg, 'Images', 'unused.png');
    },
  },
  {
    name: 'media.badName',
    code: 'media.badName',
    severity: 'error',
    mutate: (pkg) => {
      addMedia(pkg, 'Images', 'bad%name.png');
    },
  },
  {
    name: 'question.scriptStepTyped',
    code: 'question.scriptStepTyped',
    severity: 'warning',
    mutate: (pkg) => {
      clearScripts(pkg);
      firstQuestion(pkg).script = steps('showContent', 'accept');
    },
    clean: clearScripts,
  },
];

describe.each(positiveCases)('$name', ({ code, severity, mutate, clean, options }) => {
  it(`reports ${code} with severity ${severity}`, () => {
    const pkg = clonePackage();
    mutate(pkg);

    const issues = validate(pkg, options);
    const issue = issues.find((candidate) => candidate.code === code);

    expect(issue, JSON.stringify(issues)).toBeDefined();
    expect(issue?.severity).toBe(severity);
  });

  it(`does not report ${code} for a clean package`, () => {
    const pkg = clonePackage();
    clean?.(pkg);
    const issues = validate(pkg);
    expect(issues.map((issue) => issue.code)).not.toContain(code);
  });
});

describe('validate', () => {
  it('reports only the typed script step for the model fixture', () => {
    const issues = validate(createTestPackage());

    expect(issues.map((issue) => issue.code)).toEqual(['question.scriptStepTyped']);
    expect(issues[0]?.path).toBe('r1.t1.q2');
    expect(issues[0]?.params['type']).toBe('accept');
  });

  it('reports one question.scriptStepTyped warning per question', () => {
    const pkg = clonePackage();
    clearScripts(pkg);
    firstQuestion(pkg).script = steps('showContent', 'accept', 'setPrice');

    const issues = validate(pkg);

    expect(issues).toHaveLength(1);
    expect(issues[0]?.code).toBe('question.scriptStepTyped');
    expect(issues[0]?.severity).toBe('warning');
    expect(issues[0]?.path).toBe('r1.t1.q1');
    expect(issues[0]?.params['type']).toBe('accept');
  });

  it('does not report question.scriptStepTyped when every step is showContent', () => {
    const pkg = clonePackage();
    clearScripts(pkg);
    firstQuestion(pkg).script = steps('showContent', 'showContent');

    expect(validate(pkg)).toEqual([]);
  });

  it('does not report question.scriptStepTyped for a question without a script', () => {
    const pkg = clonePackage();
    clearScripts(pkg);

    expect(validate(pkg)).toEqual([]);
  });

  it('does not flag a small text package as unpackedTooLarge', () => {
    const issues = validate(clonePackage(), { packageBytes: 293 });
    expect(issues.map((issue) => issue.code)).not.toContain('package.unpackedTooLarge');
  });

  it('reports missing media referenced by the answer content', () => {
    const pkg = clonePackage();
    addAnswerItem(pkg, mediaItem('image', 'answer-missing.png'));

    const issues = validate(pkg);
    const issue = issues.find((candidate) => candidate.code === 'media.missing');

    expect(issue).toBeDefined();
    expect(issue?.params['name']).toBe('answer-missing.png');
  });

  it('does not report answer media as unused', () => {
    const pkg = clonePackage();
    addMedia(pkg, 'Images', 'answer.png');
    addAnswerItem(pkg, mediaItem('image', 'answer.png'));

    expect(validate(pkg).map((issue) => issue.code)).not.toContain('media.unused');
  });

  it('sorts by document order and then by code', () => {
    const pkg = clonePackage();
    addMedia(pkg, 'Images', 'unused.png');
    const question = firstQuestion(pkg);
    question.price = -1;
    question.type = 'auction';

    expect(validate(pkg).map((issue) => issue.code)).toEqual([
      'media.unused',
      'question.emptySlot',
      'question.unsupportedType',
      'question.scriptStepTyped',
    ]);
  });

  it('reports an empty answer content param with the question node id', () => {
    const pkg = clonePackage();
    const question = firstQuestion(pkg);
    question.params.push({ name: 'answer', isRef: false, kind: 'content', items: [] });

    const issue = validate(pkg).find((candidate) => candidate.code === 'answer.emptyContent');

    expect(issue?.severity).toBe('warning');
    expect(issue?.nodeId).toBe(question.id);
    expect(issue?.path).toBe('r1.t1.q1');
  });

  it('keeps RULES and both message tables in sync', () => {
    const codes = RULES.map((rule) => rule.code).sort();
    expect(Object.keys(messagesRu).sort()).toEqual(codes);
    expect(Object.keys(messagesEn).sort()).toEqual(codes);
  });

  it('marks quality-dependent rules as dynamic', () => {
    expect(RULES.filter((rule) => rule.severity === 'dynamic').map((rule) => rule.code)).toEqual([
      'media.badExtension',
      'media.tooLarge',
    ]);
  });
});
