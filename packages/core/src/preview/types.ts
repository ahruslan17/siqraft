import type { ContentItem } from '../model/types.js';

/**
 * One screen of the linear preview walk. Index fields point into the same
 * locations as `PackageInput.rounds`, `Round.themes` and `Theme.questions`;
 * the consumer keeps the package and resolves names/ids from the indices.
 *
 * PV01 walks regular rounds only. PV02 extends this union with special-question
 * badges and `final` scenes without changing the shapes below.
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
  readonly steps: readonly PreviewAnswerStep[];
}

export type PreviewScene =
  | PreviewPackageScene
  | PreviewRoundScene
  | PreviewTableScene
  | PreviewThemeScene
  | PreviewQuestionScene
  | PreviewAnswerScene;

/** Content batches are split by `waitForFinish`, exactly like `ShowContent`. */
export interface PreviewContentStep {
  readonly kind: 'content';
  readonly items: readonly ContentItem[];
  readonly last: boolean;
}

export interface PreviewAskStep {
  readonly kind: 'ask';
}

export type PreviewQuestionStep = PreviewContentStep | PreviewAskStep;

/** Mirrors `TableStage.Answer`: the text of the correct answer. */
export interface PreviewAnswerTextStep {
  readonly kind: 'answerText';
  readonly text: string;
}

/** PV02 adds the `answer` content batches as another step kind. */
export type PreviewAnswerStep = PreviewAnswerTextStep;

export interface PreviewOptions {
  /**
   * Package-tree node id to start from: the package itself, a round, a theme or
   * a question. Omitted (or equal to `pkg.id`) starts from the package screen.
   * A question start opens that question immediately, without a table first.
   * An id that is not in the package produces an empty scene list. Nodes in
   * final rounds produce no scenes until PV02 implements them.
   */
  readonly startNodeId?: string;
}
