import type { Question } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

export interface QuestionContext {
  readonly question: Question;
  readonly path: string;
  readonly roundName: string;
  readonly themeName: string;
}

/** Finds a question with the names of its round and theme, for the breadcrumb. */
export function findQuestionContext(pkg: PackageJson, id: string): QuestionContext | null {
  for (const [roundIndex, round] of pkg.rounds.entries()) {
    for (const [themeIndex, theme] of round.themes.entries()) {
      for (const [questionIndex, question] of theme.questions.entries()) {
        if (question.id === id) {
          return {
            question,
            path: `r${roundIndex + 1}.t${themeIndex + 1}.q${questionIndex + 1}`,
            roundName: round.name,
            themeName: theme.name,
          };
        }
      }
    }
  }
  return null;
}

/** Breadcrumb from the redesign mockup: round name / theme name, not the path. */
export function questionBreadcrumb(context: QuestionContext): string {
  return [context.roundName, context.themeName].join(' / ');
}

/** The same breadcrumb for any node id; `null` when the node is not in the package. */
export function nodeBreadcrumb(pkg: PackageJson, id: string): string | null {
  for (const round of pkg.rounds) {
    if (round.id === id) {
      return round.name;
    }
    for (const theme of round.themes) {
      if (theme.id === id) {
        return [round.name, theme.name].join(' / ');
      }
      for (const question of theme.questions) {
        if (question.id === id) {
          // History labels keep the D00 price suffix; editor crumbs use the RD06 form.
          return [round.name, theme.name, String(question.price)].join(' / ');
        }
      }
    }
  }
  return pkg.id === id ? pkg.name : null;
}
