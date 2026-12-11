import type { ContentItem, PackageInput, Param, Question, Round, Theme } from '../model/types.js';
import type {
  PreviewAnswerStep,
  PreviewContentStep,
  PreviewFinalTheme,
  PreviewOptions,
  PreviewQuestionStep,
  PreviewScene,
} from './types.js';

interface StartLocation {
  readonly kind: 'package' | 'round' | 'theme' | 'question';
  readonly roundIndex: number;
  readonly themeIndex: number;
  readonly questionIndex: number;
}

interface WalkQuestion {
  readonly themeIndex: number;
  readonly questionIndex: number;
  readonly themeName: string;
  readonly question: Question;
}

const PACKAGE_START: StartLocation = {
  kind: 'package',
  roundIndex: 0,
  themeIndex: 0,
  questionIndex: 0,
};

/**
 * Builds the linear preview walk for a package snapshot. Pure data in, pure
 * data out: no React, DOM, media bytes or side effects.
 *
 * The regular-round walk is:
 * package -> round splash -> table -> theme -> question steps -> answer, with a
 * fresh table before every question so already played cells are empty. A theme
 * start begins at the round table with preceding cells played; a question start
 * opens that question immediately (research §3.1, owner decision).
 *
 * Special questions get a badge step before their usual content. The final
 * round swaps the table for a read-only theme list and then walks the first
 * question of each playable theme; stakes and theme removal are not simulated.
 */
export function buildPreviewScenes(
  pkg: PackageInput,
  options: PreviewOptions = {},
): readonly PreviewScene[] {
  const start = resolveStart(pkg, options.startNodeId);
  if (start === null) {
    return [];
  }

  const scenes: PreviewScene[] = [];
  if (start.kind === 'package') {
    scenes.push({
      kind: 'package',
      name: pkg.name,
      logo: pkg.logo,
      comments: pkg.info.comments,
    });
  }

  for (let roundIndex = start.roundIndex; roundIndex < pkg.rounds.length; roundIndex += 1) {
    const round = pkg.rounds[roundIndex];
    if (round === undefined) {
      continue;
    }

    const roundStart = roundIndex === start.roundIndex ? start : null;
    if (isFinalRound(round)) {
      walkFinalRound(round, roundIndex, roundStart, scenes);
    } else {
      walkRegularRound(round, roundIndex, roundStart, scenes);
    }
  }

  return scenes;
}

function walkRegularRound(
  round: Round,
  roundIndex: number,
  start: StartLocation | null,
  scenes: PreviewScene[],
): void {
  const showRoundSplash = start === null || start.kind === 'package' || start.kind === 'round';
  if (showRoundSplash) {
    scenes.push({ kind: 'round', roundIndex, name: round.name });
  }

  const walk = walkQuestions(round);
  const position = start === null ? 0 : startPosition(walk, start);
  const played = new Set<string>();
  for (let index = 0; index < position; index += 1) {
    const item = walk[index];
    if (item !== undefined) {
      played.add(item.question.id);
    }
  }

  // A question start opens that question immediately. The owner selected it
  // in the tree, so the board only returns before the following question.
  const skipInitialTable = start !== null && start.kind === 'question';
  if (!skipInitialTable) {
    scenes.push({ kind: 'table', roundIndex, played: new Set(played) });
  }

  for (let index = position; index < walk.length; index += 1) {
    const item = walk[index];
    if (item === undefined) {
      continue;
    }

    // The first table is emitted above; later questions return to the board.
    if (index > position) {
      scenes.push({ kind: 'table', roundIndex, played: new Set(played) });
    }

    pushQuestionScenes(scenes, roundIndex, item);
    played.add(item.question.id);
  }
}

function walkFinalRound(
  round: Round,
  roundIndex: number,
  start: StartLocation | null,
  scenes: PreviewScene[],
): void {
  const themes = finalThemes(round);

  // The game skips a final round without a single playable theme. A question
  // start still opens the selected question, since the owner asked for it.
  if (themes.length === 0 && start?.kind !== 'question') {
    return;
  }

  const showRoundSplash = start === null || start.kind === 'package' || start.kind === 'round';
  if (showRoundSplash) {
    scenes.push({ kind: 'round', roundIndex, name: round.name });
  }

  // A question start opens that question immediately, without the theme list.
  if (start?.kind !== 'question') {
    scenes.push({ kind: 'final', roundIndex, name: round.name, themes });
  }

  for (const item of finalWalkQuestions(round, start)) {
    pushQuestionScenes(scenes, roundIndex, item);
  }
}

function pushQuestionScenes(scenes: PreviewScene[], roundIndex: number, item: WalkQuestion): void {
  scenes.push({
    kind: 'theme',
    roundIndex,
    themeIndex: item.themeIndex,
    name: item.themeName,
  });
  scenes.push({
    kind: 'question',
    roundIndex,
    themeIndex: item.themeIndex,
    questionIndex: item.questionIndex,
    steps: questionSteps(item.question),
  });
  scenes.push({
    kind: 'answer',
    roundIndex,
    themeIndex: item.themeIndex,
    questionIndex: item.questionIndex,
    steps: answerSteps(item.question),
  });
}

/** PKG node id, then round, theme and question ids in file order. */
function resolveStart(pkg: PackageInput, nodeId: string | undefined): StartLocation | null {
  if (nodeId === undefined || nodeId === pkg.id) {
    return PACKAGE_START;
  }

  for (const [roundIndex, round] of pkg.rounds.entries()) {
    if (round.id === nodeId) {
      return { kind: 'round', roundIndex, themeIndex: 0, questionIndex: 0 };
    }

    for (const [themeIndex, theme] of round.themes.entries()) {
      if (theme.id === nodeId) {
        return { kind: 'theme', roundIndex, themeIndex, questionIndex: 0 };
      }

      const questionIndex = theme.questions.findIndex((question) => question.id === nodeId);
      if (questionIndex !== -1) {
        return { kind: 'question', roundIndex, themeIndex, questionIndex };
      }
    }
  }

  return null;
}

function isFinalRound(round: Round): boolean {
  return round.type === 'final';
}

/** Questions that can be selected on the board, in the preview walk order. */
function walkQuestions(round: Round): readonly WalkQuestion[] {
  const result: WalkQuestion[] = [];
  for (const [themeIndex, theme] of round.themes.entries()) {
    for (const [questionIndex, question] of theme.questions.entries()) {
      // `price === -1` is an empty cell: shown on the board but never played.
      if (question.price !== -1) {
        result.push({ themeIndex, questionIndex, themeName: theme.name, question });
      }
    }
  }
  return result;
}

/** Index of the first walk question at or after the start node. */
function startPosition(walk: readonly WalkQuestion[], start: StartLocation): number {
  if (start.kind === 'package' || start.kind === 'round') {
    return 0;
  }

  const index = walk.findIndex((item) => {
    if (item.themeIndex !== start.themeIndex) {
      return item.themeIndex > start.themeIndex;
    }
    return start.kind === 'theme' || item.questionIndex >= start.questionIndex;
  });

  return index === -1 ? walk.length : index;
}

/**
 * Playable final themes: the game drops themes with an empty name or without
 * questions before showing the theme list.
 */
function finalThemes(round: Round): readonly PreviewFinalTheme[] {
  const themes: PreviewFinalTheme[] = [];
  for (const [themeIndex, theme] of round.themes.entries()) {
    if (isPlayableFinalTheme(theme)) {
      themes.push({ themeIndex, name: theme.name });
    }
  }
  return themes;
}

function isPlayableFinalTheme(theme: Theme): boolean {
  return theme.name !== '' && theme.questions.length > 0;
}

/**
 * Final questions per game rules: the first question of a theme is played, the
 * rest are skipped unless `PlayAllQuestionsInFinalRound` is on. The preview has
 * no removal simulation, so it walks that first question for every playable
 * theme; a question start keeps the selected question and continues with the
 * later themes.
 */
function finalWalkQuestions(round: Round, start: StartLocation | null): readonly WalkQuestion[] {
  const result: WalkQuestion[] = [];

  if (start?.kind === 'question') {
    const theme = round.themes[start.themeIndex];
    const question = theme?.questions[start.questionIndex];
    if (theme !== undefined && question !== undefined) {
      result.push({
        themeIndex: start.themeIndex,
        questionIndex: start.questionIndex,
        themeName: theme.name,
        question,
      });
    }
  }

  const firstThemeIndex =
    start?.kind === 'theme' || start?.kind === 'question' ? start.themeIndex : 0;
  const alreadyAdded =
    start?.kind === 'question'
      ? { themeIndex: start.themeIndex, questionIndex: start.questionIndex }
      : null;

  for (const [themeIndex, theme] of round.themes.entries()) {
    if (themeIndex < firstThemeIndex || !isPlayableFinalTheme(theme)) {
      continue;
    }

    const question = theme.questions[0];
    if (question === undefined) {
      continue;
    }
    if (alreadyAdded !== null && themeIndex === alreadyAdded.themeIndex) {
      continue;
    }

    result.push({ themeIndex, questionIndex: 0, themeName: theme.name, question });
  }

  return result;
}

function paramContent(question: Question, name: string): readonly ContentItem[] {
  const param: Param | undefined = question.params.find((item) => item.name === name);
  return param?.kind === 'content' ? param.items : [];
}

function contentSteps(items: readonly ContentItem[]): readonly PreviewContentStep[] {
  const batches: ContentItem[][] = [];
  let batch: ContentItem[] = [];

  // QuestionEngine flushes a batch on every `waitForFinish` item; items that
  // follow the last pause form one final batch.
  for (const item of items) {
    batch.push(item);
    if (item.waitForFinish) {
      batches.push(batch);
      batch = [];
    }
  }
  if (batch.length > 0) {
    batches.push(batch);
  }

  return batches.map((batchItems, index) => ({
    kind: 'content',
    items: batchItems,
    last: index === batches.length - 1,
  }));
}

/**
 * Badge data only: the type id and the question's non-content params. The UI
 * localizes the short in-game description from this, core keeps no i18n text.
 */
function badgeParams(question: Question): readonly Param[] {
  return question.params.filter((param) => param.kind !== 'content');
}

function questionSteps(question: Question): readonly PreviewQuestionStep[] {
  const steps: PreviewQuestionStep[] = [];

  if (question.type !== '') {
    steps.push({
      kind: 'badge',
      questionType: question.type,
      params: badgeParams(question),
    });
  }

  // The `secretNoQuestion` script has no content and no ask step: the theme and
  // price are chosen, then the answer is accepted immediately.
  if (question.type === 'secretNoQuestion') {
    return steps;
  }

  steps.push(...contentSteps(paramContent(question, 'question')), { kind: 'ask' });
  return steps;
}

function answerSteps(question: Question): readonly PreviewAnswerStep[] {
  const right = question.right[0] ?? '';
  const answerParam = question.params.find((item) => item.name === 'answer');

  // OnRightAnswer shows the correct answer text; ShowContent(answer) follows.
  // A missing `answer` param falls back to a single text item with the first
  // right answer (QuestionEngine.cs:378-460).
  //
  // An existing content param with no items is a different case (PV10): the
  // engine resolves the ref, finds an empty sequence and shows nothing at all,
  // so there is no right answer and no answer content. Siqraft's own operations
  // drop an emptied param, so this only comes from foreign packages.
  if (answerParam?.kind === 'content') {
    return answerParam.items.length === 0
      ? []
      : [{ kind: 'answerText', text: right }, ...contentSteps(answerParam.items)];
  }

  return [{ kind: 'answerText', text: right }, ...contentSteps([rightAnswerItem(right)])];
}

function rightAnswerItem(value: string): ContentItem {
  return {
    type: 'text',
    value,
    isRef: false,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}
