import type { ContentItem, PackageInput, Param, Question, Round } from '../model/types.js';
import type {
  PreviewAnswerStep,
  PreviewContentStep,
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
 */
export function buildPreviewScenes(
  pkg: PackageInput,
  options: PreviewOptions = {},
): readonly PreviewScene[] {
  const start = resolveStart(pkg, options.startNodeId);
  if (start === null) {
    return [];
  }

  const startRound = pkg.rounds[start.roundIndex];
  if (start.kind !== 'package' && (startRound === undefined || isFinalRound(startRound))) {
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
    if (round === undefined || isFinalRound(round)) {
      // PV02 adds the final theme list and its question walk.
      continue;
    }

    const isStartRound = roundIndex === start.roundIndex;
    const showRoundSplash = !isStartRound || start.kind === 'package' || start.kind === 'round';
    if (showRoundSplash) {
      scenes.push({ kind: 'round', roundIndex, name: round.name });
    }

    const walk = walkQuestions(round);
    const position = isStartRound ? startPosition(walk, start) : 0;
    const played = new Set<string>();
    for (let index = 0; index < position; index += 1) {
      const item = walk[index];
      if (item !== undefined) {
        played.add(item.question.id);
      }
    }

    // A question start opens that question immediately. The owner selected it
    // in the tree, so the board only returns before the following question.
    const skipInitialTable = isStartRound && start.kind === 'question';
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

      played.add(item.question.id);
    }
  }

  return scenes;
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

/**
 * PV01 plays the default question type only. Special types have extra steps
 * (stakes, secret answerers, `secretNoQuestion`) and are PV02's job, so they are
 * left out of the walk for now rather than shown with the wrong flow.
 */
function isRegularQuestion(question: Question): boolean {
  return question.type === '';
}

/** Questions that can be selected on the board, in the preview walk order. */
function walkQuestions(round: Round): readonly WalkQuestion[] {
  const result: WalkQuestion[] = [];
  for (const [themeIndex, theme] of round.themes.entries()) {
    for (const [questionIndex, question] of theme.questions.entries()) {
      // `price === -1` is an empty cell: shown on the board but never played.
      if (question.price !== -1 && isRegularQuestion(question)) {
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

function questionSteps(question: Question): readonly PreviewQuestionStep[] {
  return [...contentSteps(paramContent(question, 'question')), { kind: 'ask' }];
}

function answerSteps(question: Question): readonly PreviewAnswerStep[] {
  // OnRightAnswer shows the correct answer text. PV02 appends the `answer`
  // content batches (with the `right` fallback) after this step.
  return [{ kind: 'answerText', text: question.right[0] ?? '' }];
}
