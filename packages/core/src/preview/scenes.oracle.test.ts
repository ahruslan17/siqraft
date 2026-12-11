import { zipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';

import { fs, oracle, oracleSkipReason, os, path, REPO_ROOT } from '../compat/test-utils.js';
import type { ContentItem, PackageInput, Question } from '../model/types.js';
import { readPackage } from '../xml/index.js';
import { buildPreviewScenes } from './scenes.js';
import type {
  PreviewAnswerScene,
  PreviewAnswerStep,
  PreviewContentStep,
  PreviewFinalTheme,
  PreviewQuestionStep,
  PreviewScene,
} from './types.js';

/**
 * PV09: proves that the preview walk replays the SIGame engine step order.
 *
 * The oracle runs `play --trace --rules classic` on the same `.siq` the TS
 * preview reads. `mapTrace` turns engine callbacks into the preview vocabulary:
 * the engine-only bookkeeping steps (`gameThemes`, `roundThemes`, `table`,
 * `themeDeleted`, `roundEnd`, ...) either become preview scenes or are dropped
 * for a stated reason. Differences that are intentional on the preview side are
 * listed in `mapTrace` and asserted below, never ignored silently.
 */

interface TraceItem {
  readonly type: string;
  readonly placement: string;
  readonly value: string;
}

interface TraceTheme {
  readonly themeIndex: number;
  readonly name: string;
}

interface TraceCell {
  readonly themeIndex: number;
  readonly questionIndex: number;
}

interface TraceStep {
  readonly kind: string;
  readonly name?: string;
  readonly roundIndex?: number;
  readonly themeIndex?: number;
  readonly questionIndex?: number;
  readonly questionType?: string;
  readonly isDefault?: boolean;
  readonly phase?: string;
  readonly items?: readonly TraceItem[];
  readonly last?: boolean;
  readonly text?: string;
  readonly themes?: readonly TraceTheme[];
  readonly available?: readonly TraceCell[];
}

interface Trace {
  readonly rules: string;
  readonly ok: boolean;
  readonly steps: readonly TraceStep[];
}

interface TraceReport {
  readonly ok: boolean;
  readonly traces: readonly Trace[];
}

interface QuestionKey {
  readonly roundIndex: number;
  readonly themeIndex: number;
  readonly questionIndex: number;
}

interface FlatItem {
  readonly type: string;
  readonly placement: string;
  readonly value: string;
}

interface FlatContentStep {
  readonly kind: 'content';
  readonly items: readonly FlatItem[];
  readonly last: boolean;
}

/** Preview question steps without UI-only data; the badge keeps the package type. */
type FlatQuestionStep =
  | { readonly kind: 'badge'; readonly questionType: string }
  | FlatContentStep
  | { readonly kind: 'ask' };

type FlatAnswerStep = { readonly kind: 'answerText'; readonly text: string } | FlatContentStep;

interface ExpectedQuestion extends QuestionKey {
  readonly themeName: string;
  readonly steps: readonly FlatQuestionStep[];
  /** `null` when the engine shows no answer at all (see `secretNoQuestion`). */
  readonly answer: readonly FlatAnswerStep[] | null;
}

interface ExpectedTable {
  readonly roundIndex: number;
  readonly available: readonly TraceCell[];
}

interface Expectation {
  packageName: string;
  rounds: { roundIndex: number; name: string }[];
  finals: { roundIndex: number; themes: readonly PreviewFinalTheme[] }[];
  tables: ExpectedTable[];
  questions: ExpectedQuestion[];
  /** Questions the engine plays with the round default because it has no script. */
  unsupported: QuestionKey[];
  /** Questions where the engine shows no answer step but the preview has a screen. */
  withoutAnswer: QuestionKey[];
  /** Questions with an existing but empty `answer` content param (PV10). */
  emptyAnswer: QuestionKey[];
}

/**
 * `ScriptsLibrary.Scripts` at the pinned SI SHA, plus `''` (the round default
 * script) and the names core keeps after read-time aliases (`withButton` →
 * `simple`, `forYourself` → `noRisk`).
 */
const ENGINE_SCRIPT_TYPES = new Set([
  '',
  'simple',
  'stake',
  'stakeAll',
  'secret',
  'secretPublicPrice',
  'secretNoQuestion',
  'noRisk',
  'forAll',
]);

/** Preview answer screen for `secretNoQuestion`, where the engine shows nothing. */
const PREVIEW_ONLY_ANSWER: readonly FlatAnswerStep[] = [
  { kind: 'answerText', text: '' },
  {
    kind: 'content',
    items: [{ type: 'text', placement: 'screen', value: '' }],
    last: true,
  },
];

function field<T>(value: T | undefined, step: TraceStep, name: string): T {
  if (value === undefined) {
    throw new Error(`oracle trace step ${JSON.stringify(step.kind)} lacks ${name}`);
  }
  return value;
}

function keyId(key: QuestionKey): string {
  return `${key.roundIndex}:${key.themeIndex}:${key.questionIndex}`;
}

function questionAt(pkg: PackageInput, key: QuestionKey): Question {
  const question = pkg.rounds[key.roundIndex]?.themes[key.themeIndex]?.questions[key.questionIndex];
  if (question === undefined) {
    throw new Error(`no package question at ${keyId(key)}`);
  }
  return question;
}

function isEnginePlayable(question: Question): boolean {
  return question.script !== null || ENGINE_SCRIPT_TYPES.has(question.type);
}

/** Cells in the preview walk order: every question with a real price. */
function playableCells(
  pkg: PackageInput,
  roundIndex: number,
): { id: string; themeIndex: number; questionIndex: number }[] {
  const round = pkg.rounds[roundIndex];
  if (round === undefined) {
    return [];
  }

  const cells: { id: string; themeIndex: number; questionIndex: number }[] = [];
  for (const [themeIndex, theme] of round.themes.entries()) {
    for (const [questionIndex, question] of theme.questions.entries()) {
      // `price === -1` is an empty cell: shown on the board, never played.
      if (question.price !== -1) {
        cells.push({ id: question.id, themeIndex, questionIndex });
      }
    }
  }
  return cells;
}

function isPlayableFinalTheme(theme: PackageInput['rounds'][number]['themes'][number]): boolean {
  return theme.name !== '' && theme.questions.length > 0;
}

/** Playable final theme indices in package order. */
function finalThemeIndices(pkg: PackageInput, roundIndex: number): number[] {
  const round = pkg.rounds[roundIndex];
  if (round === undefined) {
    return [];
  }

  const indices: number[] = [];
  for (const [themeIndex, theme] of round.themes.entries()) {
    if (isPlayableFinalTheme(theme)) {
      indices.push(themeIndex);
    }
  }
  return indices;
}

/**
 * Builds the preview sequence the engine trace implies.
 *
 * Documented differences, each encoded here instead of skipped:
 * - badge: the preview draws it from the package `question.type`; the trace
 *   reports the effective type, so a final-round question with no explicit
 *   type is `stakeAll` with `isDefault: true` yet gets no badge. A special
 *   package type must still match the traced type name.
 * - unsupported question: the engine runs `PrepareUnsupportedQuestions`, plays
 *   the round default script and reports an empty type name, while the preview
 *   keeps the package badge. Such questions are collected in `unsupported`.
 * - `secretNoQuestion`: the script ends with `Accept`, so the engine emits no
 *   right answer and no answer content; the preview keeps an answer screen
 *   (recorded in `withoutAnswer`).
 * - `answer` param present but empty: the engine resolves the ref, emits no
 *   answer step and never calls `OnRightAnswer`; the preview produces no answer
 *   steps either and records the question in `emptyAnswer` (PV10). A missing
 *   param, including a self-closing foreign `<param>`, keeps the `right[0]`
 *   fallback on both sides.
 * - final round: the engine removes themes until one is left and plays one
 *   question; the preview lists every playable theme and walks the first
 *   question of each. `mapTrace` keeps only the engine question; the extra
 *   preview questions are asserted in `expectFinalPreviewDifference`.
 * - engine-only steps: `gameThemes`, `roundThemes` and `themeDeleted` are not
 *   preview scenes; `table` becomes the preview board with played cells, and
 *   `themeList` becomes the preview `final` scene.
 */
function mapTrace(pkg: PackageInput, steps: readonly TraceStep[]): Expectation {
  const expectation: Expectation = {
    packageName: '',
    rounds: [],
    finals: [],
    tables: [],
    questions: [],
    unsupported: [],
    withoutAnswer: [],
    emptyAnswer: [],
  };

  interface PendingQuestion extends QuestionKey {
    traceType?: { readonly name: string; readonly isDefault: boolean };
    questionSteps: FlatQuestionStep[];
    answerContent: FlatContentStep[];
    answerText?: string;
  }

  let pending: PendingQuestion | undefined;

  const finishQuestion = (): void => {
    if (pending === undefined) {
      return;
    }

    const question = questionAt(pkg, pending);
    if (!isEnginePlayable(question)) {
      expectation.unsupported.push({
        roundIndex: pending.roundIndex,
        themeIndex: pending.themeIndex,
        questionIndex: pending.questionIndex,
      });
      pending = undefined;
      return;
    }

    const themeName = pkg.rounds[pending.roundIndex]?.themes[pending.themeIndex]?.name ?? '';
    const questionSteps: FlatQuestionStep[] = [];

    if (question.type !== '') {
      questionSteps.push({ kind: 'badge', questionType: question.type });
      if (pending.traceType !== undefined && pending.traceType.name !== question.type) {
        throw new Error(
          `badge mismatch at ${keyId(pending)}: package type ${JSON.stringify(question.type)}, ` +
            `engine type ${JSON.stringify(pending.traceType.name)}`,
        );
      }
    }

    questionSteps.push(...pending.questionSteps);

    const answer: FlatAnswerStep[] | null =
      pending.answerText === undefined && pending.answerContent.length === 0
        ? null
        : [
            ...(pending.answerText === undefined
              ? []
              : [{ kind: 'answerText', text: pending.answerText } as const]),
            ...pending.answerContent,
          ];

    if (answer === null) {
      if (question.type === 'secretNoQuestion') {
        expectation.withoutAnswer.push({
          roundIndex: pending.roundIndex,
          themeIndex: pending.themeIndex,
          questionIndex: pending.questionIndex,
        });
      } else {
        const param = question.params.find((item) => item.name === 'answer');
        if (param?.kind !== 'content' || param.items.length > 0) {
          throw new Error(
            `engine shows no answer at ${keyId(pending)} without an empty answer param`,
          );
        }
        expectation.emptyAnswer.push({
          roundIndex: pending.roundIndex,
          themeIndex: pending.themeIndex,
          questionIndex: pending.questionIndex,
        });
      }
    }

    expectation.questions.push({
      roundIndex: pending.roundIndex,
      themeIndex: pending.themeIndex,
      questionIndex: pending.questionIndex,
      themeName,
      steps: questionSteps,
      answer,
    });
    pending = undefined;
  };

  for (const step of steps) {
    switch (step.kind) {
      case 'package':
        expectation.packageName = field(step.name, step, 'name');
        break;

      case 'roundStart':
        expectation.rounds.push({
          roundIndex: field(step.roundIndex, step, 'roundIndex'),
          name: field(step.name, step, 'name'),
        });
        break;

      case 'table':
        expectation.tables.push({
          roundIndex: field(step.roundIndex, step, 'roundIndex'),
          available: step.available ?? [],
        });
        break;

      case 'themeList':
        expectation.finals.push({
          roundIndex: field(step.roundIndex, step, 'roundIndex'),
          themes: (step.themes ?? []).map((theme) => ({
            themeIndex: theme.themeIndex,
            name: theme.name,
          })),
        });
        break;

      case 'questionSelected':
        finishQuestion();
        pending = {
          roundIndex: field(step.roundIndex, step, 'roundIndex'),
          themeIndex: field(step.themeIndex, step, 'themeIndex'),
          questionIndex: field(step.questionIndex, step, 'questionIndex'),
          questionSteps: [],
          answerContent: [],
        };
        break;

      case 'questionType':
        if (pending !== undefined) {
          // `isDefault` describes the round rules, not the badge: the badge
          // must follow the package question type (see `finishQuestion`).
          pending.traceType = {
            name: field(step.questionType, step, 'questionType'),
            isDefault: field(step.isDefault, step, 'isDefault'),
          };
        }
        break;

      case 'content': {
        if (pending === undefined) {
          break;
        }

        const content: FlatContentStep = {
          kind: 'content',
          items: (step.items ?? []).map((item) => ({
            type: item.type,
            placement: item.placement,
            value: item.value,
          })),
          last: field(step.last, step, 'last'),
        };

        if (field(step.phase, step, 'phase') === 'question') {
          pending.questionSteps.push(content);
        } else {
          pending.answerContent.push(content);
        }
        break;
      }

      case 'ask':
        pending?.questionSteps.push({ kind: 'ask' });
        break;

      case 'rightAnswerShown':
        if (pending !== undefined) {
          pending.answerText = field(step.text, step, 'text');
        }
        break;

      case 'roundEnd':
      case 'roundSkip':
      case 'gameEnd':
      case 'unsupportedQuestion':
        finishQuestion();
        break;

      // Engine-only bookkeeping with no preview counterpart: game themes are
      // not shown, the round theme strip is one scene for all questions, and
      // final theme removal is not simulated.
      case 'gameThemes':
      case 'roundThemes':
      case 'themeDeleted':
        break;

      default:
        // A new engine step must be mapped deliberately, not ignored.
        throw new Error(`unmapped oracle trace step ${JSON.stringify(step.kind)}`);
    }
  }

  finishQuestion();
  return expectation;
}

function flattenItems(items: readonly ContentItem[]): FlatItem[] {
  return items.map((item) => ({
    type: item.type,
    placement: item.placement,
    value: item.value,
  }));
}

function flattenQuestionStep(step: PreviewQuestionStep): FlatQuestionStep {
  if (step.kind === 'badge') {
    return { kind: 'badge', questionType: step.questionType };
  }
  if (step.kind === 'content') {
    return flattenContent(step);
  }
  return { kind: 'ask' };
}

function flattenAnswerStep(step: PreviewAnswerStep): FlatAnswerStep {
  return step.kind === 'answerText'
    ? { kind: 'answerText', text: step.text }
    : flattenContent(step);
}

function flattenContent(step: PreviewContentStep): FlatContentStep {
  return { kind: 'content', items: flattenItems(step.items), last: step.last };
}

interface PreviewQuestion {
  readonly key: QuestionKey;
  readonly themeName: string;
  readonly steps: readonly FlatQuestionStep[];
  readonly answer: readonly FlatAnswerStep[];
}

function previewQuestions(scenes: readonly PreviewScene[]): PreviewQuestion[] {
  const questions: {
    key: QuestionKey;
    themeName: string;
    steps: FlatQuestionStep[];
    answer: FlatAnswerStep[];
  }[] = [];
  let theme:
    { readonly roundIndex: number; readonly themeIndex: number; readonly name: string } | undefined;

  for (const scene of scenes) {
    if (scene.kind === 'theme') {
      theme = {
        roundIndex: scene.roundIndex,
        themeIndex: scene.themeIndex,
        name: scene.name,
      };
    } else if (scene.kind === 'question') {
      if (theme === undefined) {
        throw new Error('preview question without a preceding theme scene');
      }
      questions.push({
        key: {
          roundIndex: scene.roundIndex,
          themeIndex: scene.themeIndex,
          questionIndex: scene.questionIndex,
        },
        themeName: theme.name,
        steps: scene.steps.map(flattenQuestionStep),
        answer: [],
      });
    } else if (scene.kind === 'answer') {
      const last = questions[questions.length - 1];
      if (last === undefined) {
        throw new Error('preview answer without a preceding question scene');
      }
      last.answer = scene.steps.map(flattenAnswerStep);
    }
  }

  return questions;
}

function expectedPlayed(pkg: PackageInput, table: ExpectedTable): string[] {
  const available = new Set(
    table.available.map((cell) => `${cell.themeIndex}:${cell.questionIndex}`),
  );
  return playableCells(pkg, table.roundIndex)
    .filter((cell) => !available.has(`${cell.themeIndex}:${cell.questionIndex}`))
    .map((cell) => cell.id);
}

function expectFinalPreviewDifference(
  pkg: PackageInput,
  expectation: Expectation,
  previewOnly: readonly PreviewQuestion[],
): void {
  for (const [roundIndex, round] of pkg.rounds.entries()) {
    if (round.type !== 'final') {
      continue;
    }

    const playable = finalThemeIndices(pkg, roundIndex);
    const engineQuestions = expectation.questions.filter(
      (question) => question.roundIndex === roundIndex,
    );

    // The engine deletes themes until one is left and plays that one question.
    expect(engineQuestions).toHaveLength(playable.length > 0 ? 1 : 0);

    const engineTheme = engineQuestions[0]?.themeIndex;
    const extraThemes = previewOnly
      .filter((question) => question.key.roundIndex === roundIndex)
      .map((question) => {
        // The preview walks the first question of every playable final theme.
        expect(question.key.questionIndex).toBe(0);
        return question.key.themeIndex;
      });

    expect(extraThemes).toEqual(playable.filter((themeIndex) => themeIndex !== engineTheme));
  }
}

function expectParity(pkg: PackageInput, trace: Trace, scenes: readonly PreviewScene[]): void {
  const expectation = mapTrace(pkg, trace.steps);

  expect(scenes.filter((scene) => scene.kind === 'package').map((scene) => scene.name)).toEqual([
    expectation.packageName,
  ]);

  expect(
    scenes
      .filter((scene) => scene.kind === 'round')
      .map((scene) => ({ roundIndex: scene.roundIndex, name: scene.name })),
  ).toEqual(expectation.rounds);

  expect(
    scenes
      .filter((scene) => scene.kind === 'final')
      .map((scene) => ({ roundIndex: scene.roundIndex, themes: [...scene.themes] })),
  ).toEqual(expectation.finals);

  expect(
    scenes
      .filter((scene) => scene.kind === 'table')
      .map((scene) => ({ roundIndex: scene.roundIndex, played: [...scene.played] })),
  ).toEqual(
    expectation.tables.map((table) => ({
      roundIndex: table.roundIndex,
      played: expectedPlayed(pkg, table),
    })),
  );

  const expectedKeys = new Set(expectation.questions.map((question) => keyId(question)));
  const unsupportedKeys = new Set(expectation.unsupported.map((key) => keyId(key)));
  const emptyAnswerKeys = new Set(expectation.emptyAnswer.map((key) => keyId(key)));
  const actual = previewQuestions(scenes);
  const kept: PreviewQuestion[] = [];
  const previewOnly: PreviewQuestion[] = [];

  for (const question of actual) {
    if (expectedKeys.has(keyId(question.key))) {
      kept.push(question);
    } else {
      previewOnly.push(question);
    }
  }

  // Nothing may be dropped silently: only the unsupported question and the
  // documented extra final themes are allowed to exist only in the preview.
  const unsupportedPreview = previewOnly.filter((question) =>
    unsupportedKeys.has(keyId(question.key)),
  );
  expect(unsupportedPreview.map((question) => keyId(question.key))).toEqual(
    expectation.unsupported.map((key) => keyId(key)),
  );
  const finalOnly = previewOnly.filter((question) => !unsupportedKeys.has(keyId(question.key)));
  expectFinalPreviewDifference(pkg, expectation, finalOnly);

  expect(kept.map((question) => keyId(question.key))).toEqual(
    expectation.questions.map((question) => keyId(question)),
  );

  for (let index = 0; index < kept.length; index += 1) {
    const question = kept[index];
    const expected = expectation.questions[index];
    if (question === undefined || expected === undefined) {
      throw new Error(`question ${index} is missing from one side`);
    }

    expect(question.themeName).toBe(expected.themeName);
    expect(question.steps).toEqual(expected.steps);

    if (expected.answer === null) {
      if (emptyAnswerKeys.has(keyId(question.key))) {
        // PV10: an empty `answer` content param shows nothing, so the preview
        // answer screen has no steps and the UI draws its note.
        expect(question.answer).toEqual([]);
      } else {
        // The engine's `secretNoQuestion` script ends with `Accept`.
        expect(questionAt(pkg, question.key).type).toBe('secretNoQuestion');
        expect(question.answer).toEqual(PREVIEW_ONLY_ANSWER);
      }
    } else {
      expect(question.answer).toEqual(expected.answer);
    }
  }
}

const FIXTURE_DIR =
  path === undefined ? 'fixtures/preview' : path.join(REPO_ROOT, 'fixtures/preview');
const tmpDirs: string[] = [];

function writeArchive(fixture: string): string {
  if (fs === undefined || path === undefined || os === undefined) {
    throw new Error('Node built-ins are not available');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'siqraft-pv09-'));
  tmpDirs.push(dir);
  const target = path.join(dir, `${fixture}.siq`);
  const source = path.join(FIXTURE_DIR, `${fixture}.xml`);
  fs.writeFileSync(target, zipSync({ 'content.xml': fs.readFileSync(source) }));
  return target;
}

interface ParityRun {
  readonly pkg: PackageInput;
  readonly trace: Trace;
  readonly scenes: readonly PreviewScene[];
}

function runParity(fixture: string): ParityRun {
  if (fs === undefined) {
    throw new Error('Node built-ins are not available');
  }

  const archive = writeArchive(fixture);
  const result = oracle(['play', archive, '--rules', 'classic', '--trace']);
  expect(result.status, result.stderr).toBe(0);

  const report = JSON.parse(result.stdout) as TraceReport;
  const trace = report.traces.find((item) => item.rules === 'classic');
  if (trace === undefined) {
    throw new Error('oracle trace has no classic run');
  }
  expect(trace.ok).toBe(true);

  const pkg = readPackage(fs.readFileSync(archive)).package;
  const scenes = buildPreviewScenes(pkg);
  expectParity(pkg, trace, scenes);
  return { pkg, trace, scenes };
}

const reason = oracleSkipReason();

describe.skipIf(reason !== undefined)(
  `preview / SIGame parity${reason ? ` (skipped: ${reason})` : ''}`,
  () => {
    afterAll(() => {
      for (const dir of tmpDirs) {
        fs?.rmSync(dir, { recursive: true, force: true });
      }
    });

    it(
      'regular round: content, special types and edge cells match the trace',
      { timeout: 300_000 },
      () => {
        const { pkg, trace } = runParity('regular');

        // 3 + 7 + 2 playable questions; the `price="-1"` cell is never selected.
        expect(trace.steps.filter((step) => step.kind === 'questionSelected')).toHaveLength(12);

        const types = pkg.rounds[0]?.themes.flatMap((theme) =>
          theme.questions.map((question) => question.type),
        );
        expect(new Set(types)).toEqual(
          new Set([
            '',
            'stake',
            'stakeAll',
            'secret',
            'secretPublicPrice',
            'secretNoQuestion',
            'noRisk',
            'forAll',
            'custom',
          ]),
        );
        expect(pkg.rounds[0]?.themes.some((theme) => theme.questions.length === 0)).toBe(true);
        expect(
          pkg.rounds[0]?.themes.some((theme) =>
            theme.questions.some((question) => question.price === -1),
          ),
        ).toBe(true);

        const questionContent = trace.steps.filter(
          (step) => step.kind === 'content' && step.phase === 'question',
        );
        const items = questionContent.flatMap((step) => step.items ?? []);
        expect(new Set(items.map((item) => item.type))).toEqual(
          new Set(['text', 'image', 'audio', 'video', 'html']),
        );
        expect(new Set(items.map((item) => item.placement))).toEqual(
          new Set(['screen', 'replic', 'background']),
        );
        expect(new Set(questionContent.map((step) => step.last))).toEqual(new Set([false, true]));
      },
    );

    it(
      'final round: theme list and the first-question rule match the trace',
      { timeout: 300_000 },
      () => {
        const { pkg, trace } = runParity('final');

        // The warm-up question plus the single question the engine keeps in the final.
        expect(trace.steps.filter((step) => step.kind === 'questionSelected')).toHaveLength(2);

        const themeLists = trace.steps.filter((step) => step.kind === 'themeList');
        expect(themeLists).toHaveLength(1);
        expect(trace.steps.some((step) => step.kind === 'themeDeleted')).toBe(true);

        const finalRound = pkg.rounds.findIndex((round) => round.type === 'final');
        expect(finalRound).toBeGreaterThanOrEqual(0);
        expect(finalThemeIndices(pkg, finalRound).length).toBeGreaterThan(1);
      },
    );

    it(
      'empty answer param: no answer steps, a missing param keeps the fallback',
      { timeout: 300_000 },
      () => {
        const { pkg, trace, scenes } = runParity('empty-answer');

        expect(trace.steps.filter((step) => step.kind === 'questionSelected')).toHaveLength(2);
        expect(
          trace.steps.filter((step) => step.kind === 'rightAnswerShown').map((step) => step.text),
        ).toEqual(['Fallback right answer']);

        const emptyQuestion = questionAt(pkg, {
          roundIndex: 0,
          themeIndex: 0,
          questionIndex: 0,
        });
        expect(emptyQuestion.params.find((param) => param.name === 'answer')).toMatchObject({
          kind: 'content',
          items: [],
        });

        // The self-closing param is dropped on read, so both the engine and the
        // preview fall back to the first right answer.
        const fallbackQuestion = questionAt(pkg, {
          roundIndex: 0,
          themeIndex: 0,
          questionIndex: 1,
        });
        expect(fallbackQuestion.params.some((param) => param.name === 'answer')).toBe(false);

        const answers = scenes.filter(
          (scene): scene is PreviewAnswerScene => scene.kind === 'answer',
        );
        expect(answers.map((answer) => answer.steps.map((step) => step.kind))).toEqual([
          [],
          ['answerText', 'content'],
        ]);
      },
    );
  },
);
