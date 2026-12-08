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

/** Breadcrumb from the mockup: round name / theme name / price, not the path. */
export function questionBreadcrumb(context: QuestionContext): string {
  return [context.roundName, context.themeName, String(context.question.price)].join(' / ');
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
          return questionBreadcrumb({
            question,
            path: '',
            roundName: round.name,
            themeName: theme.name,
          });
        }
      }
    }
  }
  return pkg.id === id ? pkg.name : null;
}
