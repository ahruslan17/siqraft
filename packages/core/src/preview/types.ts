import type { ContentItem, Param } from '../model/types.js';

/**
 * One screen of the linear preview walk. Index fields point into the same
 * locations as `PackageInput.rounds`, `Round.themes` and `Theme.questions`;
 * the consumer keeps the package and resolves names/ids from the indices.
 *
 * PV02 walks regular rounds, special questions and the final round theme list.
 */
export interface PreviewPackageScene {
  readonly kind: 'package';
  readonly name: string;
  readonly logo: string;
  readonly comments: string;
}

export interface PreviewRoundScene {
  readonly kind: 'round';
  readonly roundIndex: number;
  readonly name: string;
}

export interface PreviewTableScene {
  readonly kind: 'table';
  readonly roundIndex: number;
  /**
   * Question ids already selected in this round. Their cells are drawn empty,
   * matching SICore writing `InvalidPrice` before the question starts.
   */
  readonly played: ReadonlySet<string>;
}

export interface PreviewThemeScene {
  readonly kind: 'theme';
  readonly roundIndex: number;
  readonly themeIndex: number;
  readonly name: string;
}

export interface PreviewQuestionScene {
  readonly kind: 'question';
  readonly roundIndex: number;
  readonly themeIndex: number;
  readonly questionIndex: number;
  readonly steps: readonly PreviewQuestionStep[];
}

export interface PreviewAnswerScene {
  readonly kind: 'answer';
  readonly roundIndex: number;
  readonly themeIndex: number;
  readonly questionIndex: number;
  /**
   * Answer steps in engine order. Empty when the question has an `answer`
   * content param with no items: the game shows no right answer at all (PV10),
   * and the UI draws a note instead of an empty answer card.
   */
  readonly steps: readonly PreviewAnswerStep[];
}

/** One playable theme of a final round, in package file order. */
export interface PreviewFinalTheme {
  readonly themeIndex: number;
  readonly name: string;
}

/**
 * Final round theme list. Read-only: the game removes themes one by one and
 * stakes the questions, the preview only shows the list and then walks the
 * theme questions without simulating either.
 */
export interface PreviewFinalScene {
  readonly kind: 'final';
  readonly roundIndex: number;
  readonly name: string;
  readonly themes: readonly PreviewFinalTheme[];
}

export type PreviewScene =
  | PreviewPackageScene
  | PreviewRoundScene
  | PreviewTableScene
  | PreviewThemeScene
  | PreviewQuestionScene
  | PreviewAnswerScene
  | PreviewFinalScene;

/** Content batches are split by `waitForFinish`, exactly like `ShowContent`. */
export interface PreviewContentStep {
  readonly kind: 'content';
  readonly items: readonly ContentItem[];
  readonly last: boolean;
}

export interface PreviewAskStep {
  readonly kind: 'ask';
}

/**
 * `OnQuestionStart` badge for a special question. Core keeps data only: the
 * type id and the question's non-content params, so the UI can localize the
 * short in-game description. Regular questions (`type: ''`) have no badge.
 */
export interface PreviewBadgeStep {
  readonly kind: 'badge';
  readonly questionType: string;
  readonly params: readonly Param[];
}

export type PreviewQuestionStep = PreviewBadgeStep | PreviewContentStep | PreviewAskStep;

/** Mirrors `TableStage.Answer`: the text of the correct answer. */
export interface PreviewAnswerTextStep {
  readonly kind: 'answerText';
  readonly text: string;
}

/**
 * `answer` content batches, shown after the right-answer text. Falls back to a
 * single text item with the first right answer when the param is missing. An
 * existing but empty content param yields no steps at all (PV10).
 */
export type PreviewAnswerStep = PreviewAnswerTextStep | PreviewContentStep;

export interface PreviewOptions {
  /**
   * Package-tree node id to start from: the package itself, a round, a theme or
   * a question. Omitted (or equal to `pkg.id`) starts from the package screen.
   * A question start opens that question immediately, without a table first.
   * An id that is not in the package produces an empty scene list.
   */
  readonly startNodeId?: string;
}
