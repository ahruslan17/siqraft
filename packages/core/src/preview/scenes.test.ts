import { describe, expect, it } from 'vitest';

import type { ContentItem, PackageInput, Param, Question, Round, Theme } from '../model/types.js';
import { emptyInfo } from '../model/types.js';
import { contentParam, createTestPackageInput, textItem } from '../model/test-fixtures.js';
import { buildPreviewScenes } from './scenes.js';
import type {
  PreviewAnswerScene,
  PreviewBadgeStep,
  PreviewContentStep,
  PreviewFinalScene,
  PreviewQuestionScene,
  PreviewScene,
  PreviewTableScene,
} from './types.js';

function question(
  id: string,
  price: number,
  value: string,
  overrides: Partial<Pick<Question, 'type' | 'right' | 'params'>> = {},
): Question {
  return {
    id,
    price,
    type: '',
    info: emptyInfo(),
    script: null,
    params: [{ name: 'question', isRef: false, kind: 'content', items: [textItem(value)] }],
    right: ['Right'],
    wrong: [],
    ...overrides,
  };
}

function theme(id: string, name: string, questions: readonly Question[]): Theme {
  return { id, name, info: emptyInfo(), questions };
}

function round(id: string, name: string, themes: readonly Theme[], type = 'standart'): Round {
  return { id, name, type, info: emptyInfo(), themes };
}

function packageWith(rounds: readonly Round[], patch: Partial<PackageInput> = {}): PackageInput {
  const base = createTestPackageInput();
  return {
    ...base,
    name: 'Regular package',
    logo: 'logo.png',
    info: { ...base.info, comments: 'Made with Siqraft' },
    rounds,
    ...patch,
  };
}

/** Two rounds; three regular questions, two themes in the first round. */
function regularPackage(): PackageInput {
  return packageWith([
    round('r1', 'Round 1', [
      theme('t1', 'T1', [
        question('q1', 100, 'Q1'),
        question('q2', 200, 'Q2', { right: ['Second right'] }),
      ]),
      theme('t2', 'T2', [question('q3', 300, 'Q3')]),
    ]),
    round('r2', 'Round 2', [theme('t3', 'T3', [question('q4', 400, 'Q4')])]),
  ]);
}

/** Final round with playable, unnamed and empty themes plus a regular round. */
function finalPackage(): PackageInput {
  return packageWith([
    round('r1', 'Round 1', [theme('t1', 'T1', [question('q1', 100, 'Q1')])]),
    round(
      'rf',
      'Final',
      [
        theme('tf1', 'Final A', [question('f1', 0, 'F1'), question('f2', 0, 'F2')]),
        theme('tf2', 'Final B', [question('f3', 0, 'F3')]),
        theme('tempty', '', [question('f4', 0, 'F4')]),
        theme('tnoq', 'No questions', []),
      ],
      'final',
    ),
  ]);
}

function scenesOfKind<K extends PreviewScene['kind']>(
  scenes: readonly PreviewScene[],
  kind: K,
): readonly Extract<PreviewScene, { kind: K }>[] {
  return scenes.filter((scene): scene is Extract<PreviewScene, { kind: K }> => scene.kind === kind);
}

function tablePlayed(scenes: readonly PreviewScene[]): string[][] {
  return scenesOfKind(scenes, 'table').map((scene: PreviewTableScene) => [...scene.played]);
}

function questionScenes(scenes: readonly PreviewScene[]): readonly PreviewQuestionScene[] {
  return scenesOfKind(scenes, 'question');
}

function badgeOf(scene: PreviewQuestionScene | undefined): PreviewBadgeStep | undefined {
  const step = scene?.steps[0];
  return step?.kind === 'badge' ? step : undefined;
}

const PRICE_RANGE = {
  name: 'price',
  isRef: false,
  kind: 'numberSet',
  minimum: 100,
  maximum: 500,
  step: 100,
} as const;

describe('buildPreviewScenes', () => {
  it('walks package, round, table, theme, question and answer with played cells', () => {
    const scenes = buildPreviewScenes(regularPackage());

    expect(scenes.map((scene) => scene.kind)).toEqual([
      'package',
      'round',
      'table',
      'theme',
      'question',
      'answer',
      'table',
      'theme',
      'question',
      'answer',
      'table',
      'theme',
      'question',
      'answer',
      'round',
      'table',
      'theme',
      'question',
      'answer',
    ]);

    expect(scenes[0]).toEqual({
      kind: 'package',
      name: 'Regular package',
      logo: 'logo.png',
      comments: 'Made with Siqraft',
    });
    expect(scenes[1]).toEqual({ kind: 'round', roundIndex: 0, name: 'Round 1' });
    expect(tablePlayed(scenes)).toEqual([[], ['q1'], ['q1', 'q2'], []]);
  });

  it('turns question content into content batches followed by the ask step', () => {
    const scenes = buildPreviewScenes(regularPackage());
    const first = questionScenes(scenes)[0];

    expect(first?.steps.map((step) => step.kind)).toEqual(['content', 'ask']);

    const answer = scenesOfKind(scenes, 'answer')[0];
    expect(answer).toEqual({
      kind: 'answer',
      roundIndex: 0,
      themeIndex: 0,
      questionIndex: 0,
      steps: [
        { kind: 'answerText', text: 'Right' },
        { kind: 'content', items: [textItem('Right')], last: true },
      ],
    });
  });

  it('splits content on waitForFinish and marks only the last batch', () => {
    const items: readonly ContentItem[] = [
      textItem('a'),
      { ...textItem('b'), waitForFinish: false },
      textItem('c'),
      { ...textItem('d'), waitForFinish: false },
      { ...textItem('e'), waitForFinish: false },
    ];
    const pkg = packageWith([
      round('r1', 'R', [
        theme('t1', 'T', [
          question('q1', 100, '', {
            params: [{ name: 'question', isRef: false, kind: 'content', items }],
          }),
        ]),
      ]),
    ]);

    const scenes = buildPreviewScenes(pkg);
    const steps = questionScenes(scenes)[0]?.steps ?? [];

    expect(steps.map((step) => step.kind)).toEqual(['content', 'content', 'content', 'ask']);

    const content = steps.filter(
      (step): step is Extract<(typeof steps)[number], { kind: 'content' }> =>
        step.kind === 'content',
    );
    expect(content.map((step) => step.items.map((item) => item.value))).toEqual([
      ['a'],
      ['b', 'c'],
      ['d', 'e'],
    ]);
    expect(content.map((step) => step.last)).toEqual([false, false, true]);
  });

  it('starts from a round node with the round splash', () => {
    const scenes = buildPreviewScenes(regularPackage(), { startNodeId: 'r2' });

    expect(scenes.map((scene) => scene.kind)).toEqual([
      'round',
      'table',
      'theme',
      'question',
      'answer',
    ]);
    expect(scenes[0]).toEqual({ kind: 'round', roundIndex: 1, name: 'Round 2' });
    expect(scenes[1]).toEqual({ kind: 'table', roundIndex: 1, played: new Set() });
  });

  it('starts from a theme node at its round table with earlier cells played', () => {
    const scenes = buildPreviewScenes(regularPackage(), { startNodeId: 't2' });

    expect(scenes.map((scene) => scene.kind)).toEqual([
      'table',
      'theme',
      'question',
      'answer',
      'round',
      'table',
      'theme',
      'question',
      'answer',
    ]);
    expect(scenes[0]).toEqual({ kind: 'table', roundIndex: 0, played: new Set(['q1', 'q2']) });
    expect(scenes[1]).toEqual({ kind: 'theme', roundIndex: 0, themeIndex: 1, name: 'T2' });
  });

  it('starts from a question node by opening that question immediately', () => {
    const scenes = buildPreviewScenes(regularPackage(), { startNodeId: 'q2' });

    expect(scenes.map((scene) => scene.kind)).toEqual([
      'theme',
      'question',
      'answer',
      'table',
      'theme',
      'question',
      'answer',
      'round',
      'table',
      'theme',
      'question',
      'answer',
    ]);
    expect(scenes[0]).toEqual({ kind: 'theme', roundIndex: 0, themeIndex: 0, name: 'T1' });
    expect(questionScenes(scenes)[0]).toMatchObject({
      roundIndex: 0,
      themeIndex: 0,
      questionIndex: 1,
    });
    expect(scenesOfKind(scenes, 'table')[0]).toEqual({
      kind: 'table',
      roundIndex: 0,
      played: new Set(['q1', 'q2']),
    });
  });

  it('starts from a question in a later round without earlier rounds', () => {
    const scenes = buildPreviewScenes(regularPackage(), { startNodeId: 'q4' });

    expect(scenes.map((scene) => scene.kind)).toEqual(['theme', 'question', 'answer']);
    expect(scenes[0]).toEqual({ kind: 'theme', roundIndex: 1, themeIndex: 0, name: 'T3' });
  });

  it('treats the package node id as the package start', () => {
    const pkg = regularPackage();
    const fromPackage = buildPreviewScenes(pkg);

    expect(buildPreviewScenes(pkg, { startNodeId: pkg.id })).toEqual(fromPackage);
  });

  it('returns no scenes for an unknown node id', () => {
    expect(buildPreviewScenes(regularPackage(), { startNodeId: 'missing' })).toEqual([]);
  });
});

describe('special questions', () => {
  interface TypeCase {
    readonly type: string;
    readonly params: readonly Param[];
    readonly steps: readonly string[];
    readonly badgeParams: readonly Param[];
  }

  const cases: readonly TypeCase[] = [
    {
      type: '',
      params: [contentParam('question', textItem('Q'))],
      steps: ['content', 'ask'],
      badgeParams: [],
    },
    {
      type: 'stake',
      params: [contentParam('question', textItem('Q'))],
      steps: ['badge', 'content', 'ask'],
      badgeParams: [],
    },
    {
      type: 'stakeAll',
      params: [contentParam('question', textItem('Q'))],
      steps: ['badge', 'content', 'ask'],
      badgeParams: [],
    },
    {
      type: 'secret',
      params: [
        { name: 'theme', isRef: false, kind: 'simple', value: 'New theme' },
        PRICE_RANGE,
        { name: 'selectionMode', isRef: false, kind: 'simple', value: 'exceptCurrent' },
        contentParam('question', textItem('Q')),
      ],
      steps: ['badge', 'content', 'ask'],
      badgeParams: [
        { name: 'theme', isRef: false, kind: 'simple', value: 'New theme' },
        PRICE_RANGE,
        { name: 'selectionMode', isRef: false, kind: 'simple', value: 'exceptCurrent' },
      ],
    },
    {
      type: 'secretPublicPrice',
      params: [
        { name: 'theme', isRef: false, kind: 'simple', value: 'New theme' },
        PRICE_RANGE,
        { name: 'selectionMode', isRef: false, kind: 'simple', value: 'any' },
        contentParam('question', textItem('Q')),
      ],
      steps: ['badge', 'content', 'ask'],
      badgeParams: [
        { name: 'theme', isRef: false, kind: 'simple', value: 'New theme' },
        PRICE_RANGE,
        { name: 'selectionMode', isRef: false, kind: 'simple', value: 'any' },
      ],
    },
    {
      // The game script has no question content and no ask step.
      type: 'secretNoQuestion',
      params: [
        PRICE_RANGE,
        { name: 'selectionMode', isRef: false, kind: 'simple', value: 'current' },
      ],
      steps: ['badge'],
      badgeParams: [
        PRICE_RANGE,
        { name: 'selectionMode', isRef: false, kind: 'simple', value: 'current' },
      ],
    },
    {
      type: 'noRisk',
      params: [contentParam('question', textItem('Q'))],
      steps: ['badge', 'content', 'ask'],
      badgeParams: [],
    },
    {
      // Legacy v4 name, normalized to `noRisk` on read but kept for v5 input.
      type: 'forYourself',
      params: [contentParam('question', textItem('Q'))],
      steps: ['badge', 'content', 'ask'],
      badgeParams: [],
    },
    {
      type: 'forAll',
      params: [
        contentParam('question', textItem('Q')),
        { name: 'completionMode', isRef: false, kind: 'simple', value: 'firstCorrect' },
      ],
      steps: ['badge', 'content', 'ask'],
      badgeParams: [
        { name: 'completionMode', isRef: false, kind: 'simple', value: 'firstCorrect' },
      ],
    },
  ];

  it.each(cases)('walks "$type" with the badge data and regular flow', (item) => {
    const pkg = packageWith([
      round('r1', 'R', [
        theme('t1', 'T', [question('q1', 100, '', { type: item.type, params: item.params })]),
      ]),
    ]);

    const scene = questionScenes(buildPreviewScenes(pkg))[0];
    expect(scene?.steps.map((step) => step.kind)).toEqual(item.steps);

    if (item.type === '') {
      expect(badgeOf(scene)).toBeUndefined();
    } else {
      expect(badgeOf(scene)).toEqual({
        kind: 'badge',
        questionType: item.type,
        params: item.badgeParams,
      });
    }
  });

  it('walks special questions in place, with their cells marked played', () => {
    const pkg = packageWith([
      round('r1', 'R', [
        theme('t1', 'T', [
          question('q1', 100, 'Q1'),
          question('q2', 200, 'Q2', { type: 'stake' }),
          question('q3', 300, 'Q3'),
        ]),
      ]),
    ]);

    const scenes = buildPreviewScenes(pkg);

    expect(questionScenes(scenes).map((scene) => scene.questionIndex)).toEqual([0, 1, 2]);
    expect(tablePlayed(scenes)).toEqual([[], ['q1'], ['q1', 'q2']]);
    expect(badgeOf(questionScenes(scenes)[1])).toMatchObject({
      kind: 'badge',
      questionType: 'stake',
    });
  });

  it('starts from a special question node by opening it immediately', () => {
    const pkg = packageWith([
      round('r1', 'R', [
        theme('t1', 'T', [
          question('q1', 100, 'Q1'),
          question('q2', 200, 'Stake', { type: 'stake' }),
          question('q3', 300, 'Q3'),
        ]),
      ]),
    ]);

    const scenes = buildPreviewScenes(pkg, { startNodeId: 'q2' });

    expect(scenes.map((scene) => scene.kind)).toEqual([
      'theme',
      'question',
      'answer',
      'table',
      'theme',
      'question',
      'answer',
    ]);
    expect(badgeOf(questionScenes(scenes)[0])).toMatchObject({
      kind: 'badge',
      questionType: 'stake',
    });
    expect(tablePlayed(scenes)).toEqual([['q1', 'q2']]);
  });
});

describe('final round', () => {
  it('shows the read-only theme list and then the first question of each playable theme', () => {
    const scenes = buildPreviewScenes(finalPackage());

    expect(scenes.map((scene) => scene.kind)).toEqual([
      'package',
      'round',
      'table',
      'theme',
      'question',
      'answer',
      'round',
      'final',
      'theme',
      'question',
      'answer',
      'theme',
      'question',
      'answer',
    ]);

    const final = scenesOfKind(scenes, 'final')[0];
    expect(final).toEqual({
      kind: 'final',
      roundIndex: 1,
      name: 'Final',
      themes: [
        { themeIndex: 0, name: 'Final A' },
        { themeIndex: 1, name: 'Final B' },
      ],
    } satisfies PreviewFinalScene);

    // Only the first question of a final theme is played; no table scenes.
    expect(questionScenes(scenes).map((scene) => [scene.themeIndex, scene.questionIndex])).toEqual([
      [0, 0],
      [0, 0],
      [1, 0],
    ]);
    expect(tablePlayed(scenes)).toEqual([[]]);
  });

  it('does not add a stake badge to the final round implicit stake', () => {
    const scenes = buildPreviewScenes(finalPackage());
    const finalQuestion = questionScenes(scenes)[1];

    expect(finalQuestion?.steps.map((step) => step.kind)).toEqual(['content', 'ask']);
  });

  it('starts from the final round node with the round splash and the theme list', () => {
    const scenes = buildPreviewScenes(finalPackage(), { startNodeId: 'rf' });

    expect(scenes.map((scene) => scene.kind)).toEqual([
      'round',
      'final',
      'theme',
      'question',
      'answer',
      'theme',
      'question',
      'answer',
    ]);
  });

  it('starts from a final theme node at the theme list from that theme', () => {
    const scenes = buildPreviewScenes(finalPackage(), { startNodeId: 'tf2' });

    expect(scenes.map((scene) => scene.kind)).toEqual(['final', 'theme', 'question', 'answer']);
    expect(tablePlayed(scenes)).toEqual([]);
    expect(questionScenes(scenes)[0]).toMatchObject({ themeIndex: 1, questionIndex: 0 });
  });

  it('starts from a final question node by opening it immediately', () => {
    const scenes = buildPreviewScenes(finalPackage(), { startNodeId: 'f1' });

    // The selected question opens first, then the later final theme follows;
    // the second question of the same theme is still skipped.
    expect(scenes.map((scene) => scene.kind)).toEqual([
      'theme',
      'question',
      'answer',
      'theme',
      'question',
      'answer',
    ]);
    expect(questionScenes(scenes).map((scene) => [scene.themeIndex, scene.questionIndex])).toEqual([
      [0, 0],
      [1, 0],
    ]);
    expect(scenesOfKind(scenes, 'final')).toEqual([]);
  });
});

describe('answer content', () => {
  it('splits the `answer` param into batches after the right-answer text', () => {
    const answerItems: readonly ContentItem[] = [
      textItem('First'),
      { ...textItem('Second'), waitForFinish: false },
      textItem('Third'),
    ];
    const pkg = packageWith([
      round('r1', 'R', [
        theme('t1', 'T', [
          question('q1', 100, 'Q1', {
            right: ['Right'],
            params: [
              contentParam('question', textItem('Q1')),
              contentParam('answer', ...answerItems),
            ],
          }),
        ]),
      ]),
    ]);

    const answer = scenesOfKind(buildPreviewScenes(pkg), 'answer')[0];

    expect(answer?.steps.map((step) => step.kind)).toEqual(['answerText', 'content', 'content']);
    expect(answer?.steps[0]).toEqual({ kind: 'answerText', text: 'Right' });

    const content = answer?.steps.filter(
      (step): step is PreviewContentStep => step.kind === 'content',
    );
    expect(content?.map((step) => step.items.map((item) => item.value))).toEqual([
      ['First'],
      ['Second', 'Third'],
    ]);
    expect(content?.map((step) => step.last)).toEqual([false, true]);
  });

  it('falls back to the right answer when the `answer` param is missing', () => {
    const pkg = packageWith([
      round('r1', 'R', [theme('t1', 'T', [question('q1', 100, 'Q1', { right: ['Only right'] })])]),
    ]);

    const answer = scenesOfKind(buildPreviewScenes(pkg), 'answer')[0];

    expect(answer?.steps).toEqual([
      { kind: 'answerText', text: 'Only right' },
      { kind: 'content', items: [textItem('Only right')], last: true },
    ]);
  });

  it('falls back to the right answer when the `answer` param has no items', () => {
    const pkg = packageWith([
      round('r1', 'R', [
        theme('t1', 'T', [
          question('q1', 100, 'Q1', {
            right: ['Right'],
            params: [contentParam('question', textItem('Q1')), contentParam('answer')],
          }),
        ]),
      ]),
    ]);

    const answer = scenesOfKind(buildPreviewScenes(pkg), 'answer')[0];

    expect(answer?.steps).toEqual([
      { kind: 'answerText', text: 'Right' },
      { kind: 'content', items: [textItem('Right')], last: true },
    ]);
  });
});

describe('buildPreviewScenes edge cases', () => {
  it('returns only the package scene for an empty package', () => {
    const scenes = buildPreviewScenes(packageWith([], { name: 'Empty' }));

    expect(scenes).toEqual([
      { kind: 'package', name: 'Empty', logo: 'logo.png', comments: 'Made with Siqraft' },
    ]);
  });

  it('skips empty themes, empty cells and questions without content', () => {
    const pkg = packageWith([
      round('r1', 'R', [
        theme('t0', 'Empty theme', []),
        theme('t1', 'T', [
          question('q1', -1, 'Empty cell'),
          question('q2', 100, ''),
          question('q3', 200, '', { params: [] }),
        ]),
      ]),
    ]);

    const scenes = buildPreviewScenes(pkg);

    expect(scenesOfKind(scenes, 'theme').map((scene) => scene.name)).toEqual(['T', 'T']);
    expect(questionScenes(scenes).map((scene) => scene.questionIndex)).toEqual([1, 2]);
    expect(questionScenes(scenes)[0]?.steps).toEqual([
      { kind: 'content', items: [textItem('')], last: true },
      { kind: 'ask' },
    ]);
    expect(questionScenes(scenes)[1]?.steps).toEqual([{ kind: 'ask' }]);
    expect(tablePlayed(scenes)).toEqual([[], ['q2']]);
  });

  it('keeps an answer scene with empty text when there is no right answer', () => {
    const pkg = packageWith([
      round('r1', 'R', [theme('t1', 'T', [question('q1', 100, 'Q1', { right: [] })])]),
    ]);

    const answer = scenesOfKind(buildPreviewScenes(pkg), 'answer')[0];
    expect(answer).toEqual({
      kind: 'answer',
      roundIndex: 0,
      themeIndex: 0,
      questionIndex: 0,
      steps: [
        { kind: 'answerText', text: '' },
        { kind: 'content', items: [textItem('')], last: true },
      ],
    } satisfies PreviewAnswerScene);
  });

  it('skips a final round without a playable theme', () => {
    const pkg = packageWith([
      round('r1', 'Round 1', [theme('t1', 'T1', [question('q1', 100, 'Q1')])]),
      round('rf', 'Final', [theme('t2', '', [question('q2', 0, 'Q2')])], 'final'),
    ]);

    const scenes = buildPreviewScenes(pkg);

    expect(scenesOfKind(scenes, 'final')).toEqual([]);
    expect(scenes.map((scene) => scene.kind)).toEqual([
      'package',
      'round',
      'table',
      'theme',
      'question',
      'answer',
    ]);
    expect(buildPreviewScenes(pkg, { startNodeId: 'rf' })).toEqual([]);
  });
});
