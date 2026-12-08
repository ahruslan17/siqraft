import { questionFlags, questionTitle, type NodeKind, type QuestionFlag } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

export interface SelectedNode {
  readonly id: string;
  readonly path: string;
  readonly kind: NodeKind;
  readonly title: string;
  readonly price?: number;
  readonly type?: string;
  readonly flags: readonly QuestionFlag[];
}

/** Finds a node by its in-memory id, returning its canonical path and title. */
export function findNode(pkg: PackageJson, id: string): SelectedNode | null {
  if (pkg.id === id) {
    return { id, path: '', kind: 'package', title: pkg.name, flags: [] };
  }

  for (const [roundIndex, round] of pkg.rounds.entries()) {
    const roundPath = `r${roundIndex + 1}`;
    if (round.id === id) {
      return { id, path: roundPath, kind: 'round', title: round.name, flags: [] };
    }

    for (const [themeIndex, theme] of round.themes.entries()) {
      const themePath = `${roundPath}.t${themeIndex + 1}`;
      if (theme.id === id) {
        return { id, path: themePath, kind: 'theme', title: theme.name, flags: [] };
      }

      for (const [questionIndex, question] of theme.questions.entries()) {
        if (question.id === id) {
          return {
            id,
            path: `${themePath}.q${questionIndex + 1}`,
            kind: 'question',
            title: questionTitle(question),
            price: question.price,
            ...(question.type === '' ? {} : { type: question.type }),
            flags: questionFlags(question),
          };
        }
      }
    }
  }

  return null;
}

/** First question id, or the first node when the package has no questions. */
export function firstNodeId(pkg: PackageJson): string | null {
  for (const round of pkg.rounds) {
    for (const theme of round.themes) {
      const question = theme.questions[0];
      if (question !== undefined) {
        return question.id;
      }
    }
  }

  for (const round of pkg.rounds) {
    const theme = round.themes[0];
    if (theme !== undefined) {
      return theme.id;
    }
    return round.id;
  }

  return pkg.id;
}
