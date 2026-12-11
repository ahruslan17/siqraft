import { describe, expect, it } from 'vitest';

import type { ContentItem, PackageInput, Question, Round, Theme } from '../model/types.js';
import { emptyInfo } from '../model/types.js';
import { createTestPackageInput, textItem } from '../model/test-fixtures.js';
import { buildPreviewScenes } from './scenes.js';
import type {
  PreviewAnswerScene,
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
      steps: [{ kind: 'answerText', text: 'Right' }],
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
      steps: [{ kind: 'answerText', text: '' }],
    } satisfies PreviewAnswerScene);
  });

  it('does not walk special questions yet and skips them when starting from one', () => {
    const pkg = packageWith([
      round('r1', 'R', [
        theme('t1', 'T', [
          question('q1', 100, 'Q1'),
          question('q2', 200, 'Stake', { type: 'stake' }),
          question('q3', 300, 'Q3'),
        ]),
      ]),
    ]);

    const full = buildPreviewScenes(pkg);
    expect(questionScenes(full).map((scene) => scene.questionIndex)).toEqual([0, 2]);
    expect(tablePlayed(full)).toEqual([[], ['q1']]);

    const fromSpecial = buildPreviewScenes(pkg, { startNodeId: 'q2' });
    expect(questionScenes(fromSpecial).map((scene) => scene.questionIndex)).toEqual([2]);
    expect(fromSpecial.map((scene) => scene.kind)).toEqual(['theme', 'question', 'answer']);
    expect(tablePlayed(fromSpecial)).toEqual([]);
  });

  it('skips final rounds until PV02', () => {
    const pkg = packageWith([
      round('r1', 'Round 1', [theme('t1', 'T1', [question('q1', 100, 'Q1')])]),
      round('r2', 'Final', [theme('t2', 'T2', [question('q2', 0, 'Q2')])], 'final'),
    ]);

    const scenes = buildPreviewScenes(pkg);

    expect(scenesOfKind(scenes, 'round').map((scene) => scene.name)).toEqual(['Round 1']);
    expect(questionScenes(scenes).map((scene) => scene.questionIndex)).toEqual([0]);
    expect(buildPreviewScenes(pkg, { startNodeId: 'r2' })).toEqual([]);
    expect(buildPreviewScenes(pkg, { startNodeId: 'q2' })).toEqual([]);
  });
});
