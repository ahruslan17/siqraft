import type { Package, Question, Round, Theme } from '../model/types.js';

/**
 * Immutable array/package helpers used only by operations. Kept in this module
 * so dependency-cruiser can prevent the rest of `core` from using them.
 */

export function insertAt<T>(items: readonly T[], index: number, value: T): T[] {
  return [...items.slice(0, index), value, ...items.slice(index)];
}

export function removeAt<T>(items: readonly T[], index: number): T[] {
  return [...items.slice(0, index), ...items.slice(index + 1)];
}

export function replaceAt<T>(items: readonly T[], index: number, value: T): T[] {
  return [...items.slice(0, index), value, ...items.slice(index + 1)];
}

/** Moves an item so that it ends up at `toIndex`; indexes are final positions. */
export function moveItem<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  const item = items[fromIndex];
  if (item === undefined) {
    return [...items];
  }
  return insertAt(removeAt(items, fromIndex), toIndex, item);
}

export function withRound(pkg: Package, roundIndex: number, round: Round): Package {
  return { ...pkg, rounds: replaceAt(pkg.rounds, roundIndex, round) };
}

export function withTheme(
  pkg: Package,
  roundIndex: number,
  themeIndex: number,
  theme: Theme,
): Package {
  const round = pkg.rounds[roundIndex];
  if (round === undefined) {
    return pkg;
  }
  return withRound(pkg, roundIndex, {
    ...round,
    themes: replaceAt(round.themes, themeIndex, theme),
  });
}

export function insertRound(pkg: Package, index: number, round: Round): Package {
  return { ...pkg, rounds: insertAt(pkg.rounds, index, round) };
}

export function insertTheme(
  pkg: Package,
  roundIndex: number,
  index: number,
  theme: Theme,
): Package {
  const round = pkg.rounds[roundIndex];
  if (round === undefined) {
    return pkg;
  }
  return withRound(pkg, roundIndex, { ...round, themes: insertAt(round.themes, index, theme) });
}

export function insertQuestion(
  pkg: Package,
  roundIndex: number,
  themeIndex: number,
  index: number,
  question: Question,
): Package {
  const round = pkg.rounds[roundIndex];
  const theme = round?.themes[themeIndex];
  if (round === undefined || theme === undefined) {
    return pkg;
  }
  const updated: Theme = {
    ...theme,
    questions: insertAt(theme.questions, index, question),
  };
  return withTheme(pkg, roundIndex, themeIndex, updated);
}
