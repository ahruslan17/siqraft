import type { NodeId, Package, Question, Round, Theme } from './types.js';

export type NodeKind = 'package' | 'round' | 'theme' | 'question';

/** Address of a node: either a stable in-memory id or a document path. */
export type NodeRef = { readonly id: NodeId } | { readonly path: string };

export interface ParsedPath {
  readonly kind: NodeKind;
  readonly indices: readonly number[];
}

/** A node found in a package, together with its canonical path and indices. */
export type ResolvedNode =
  | {
      readonly kind: 'package';
      readonly node: Package;
      readonly path: string;
      readonly indices: readonly number[];
    }
  | {
      readonly kind: 'round';
      readonly node: Round;
      readonly path: string;
      readonly indices: readonly number[];
    }
  | {
      readonly kind: 'theme';
      readonly node: Theme;
      readonly path: string;
      readonly indices: readonly number[];
    }
  | {
      readonly kind: 'question';
      readonly node: Question;
      readonly path: string;
      readonly indices: readonly number[];
    };

/** Thrown by `parsePath` for anything that is not a canonical node path. */
export class InvalidPathError extends Error {
  readonly code = 'ref.invalidPath';

  constructor(path: string) {
    super(`Invalid node path: ${path}`);
    this.name = 'InvalidPathError';
  }
}

const ROUND_PATH = /^r([1-9]\d*)(?:\.t([1-9]\d*)(?:\.q([1-9]\d*))?)?$/u;

/**
 * Parses a path such as `r1`, `r1.t3`, `r1.t3.q2`. Empty string and `pkg` mean
 * the package itself. Indices are 1-based, so `r0`, `r1.q1` and trailing
 * segments are rejected.
 */
export function parsePath(path: string): ParsedPath {
  if (path === '' || path === 'pkg') {
    return { kind: 'package', indices: [] };
  }

  const match = ROUND_PATH.exec(path);
  const roundText = match?.[1];
  if (match === null || roundText === undefined) {
    throw new InvalidPathError(path);
  }

  const indices = [Number(roundText) - 1];
  const themeText = match[2];
  if (themeText !== undefined) {
    indices.push(Number(themeText) - 1);
    const questionText = match[3];
    if (questionText !== undefined) {
      indices.push(Number(questionText) - 1);
    }
  }

  return {
    kind: indices.length === 1 ? 'round' : indices.length === 2 ? 'theme' : 'question',
    indices,
  };
}

function packageVisit(pkg: Package): ResolvedNode {
  return { kind: 'package', node: pkg, path: '', indices: [] };
}

function roundVisit(round: Round, roundIndex: number): ResolvedNode {
  return { kind: 'round', node: round, path: `r${roundIndex + 1}`, indices: [roundIndex] };
}

function themeVisit(theme: Theme, roundIndex: number, themeIndex: number): ResolvedNode {
  return {
    kind: 'theme',
    node: theme,
    path: `r${roundIndex + 1}.t${themeIndex + 1}`,
    indices: [roundIndex, themeIndex],
  };
}

function questionVisit(
  question: Question,
  roundIndex: number,
  themeIndex: number,
  questionIndex: number,
): ResolvedNode {
  return {
    kind: 'question',
    node: question,
    path: `r${roundIndex + 1}.t${themeIndex + 1}.q${questionIndex + 1}`,
    indices: [roundIndex, themeIndex, questionIndex],
  };
}

/** Resolves a `{id}` or `{path}` reference; `undefined` when the node is absent. */
export function resolveRef(pkg: Package, ref: NodeRef): ResolvedNode | undefined {
  return 'id' in ref ? resolveById(pkg, ref.id) : resolveByPath(pkg, ref.path);
}

function resolveByPath(pkg: Package, path: string): ResolvedNode | undefined {
  const { kind, indices } = parsePath(path);
  if (kind === 'package') {
    return packageVisit(pkg);
  }

  const roundIndex = indices[0];
  const round = roundIndex === undefined ? undefined : pkg.rounds[roundIndex];
  if (round === undefined || roundIndex === undefined) {
    return undefined;
  }
  if (kind === 'round') {
    return roundVisit(round, roundIndex);
  }

  const themeIndex = indices[1];
  const theme = themeIndex === undefined ? undefined : round.themes[themeIndex];
  if (theme === undefined || themeIndex === undefined) {
    return undefined;
  }
  if (kind === 'theme') {
    return themeVisit(theme, roundIndex, themeIndex);
  }

  const questionIndex = indices[2];
  const question = questionIndex === undefined ? undefined : theme.questions[questionIndex];
  if (question === undefined || questionIndex === undefined) {
    return undefined;
  }

  return questionVisit(question, roundIndex, themeIndex, questionIndex);
}

function resolveById(pkg: Package, id: NodeId): ResolvedNode | undefined {
  let found: ResolvedNode | undefined;

  walk(pkg, (visit) => {
    if (found === undefined && visit.node.id === id) {
      found = visit;
    }
  });

  return found;
}

/** Canonical path of the node with `id`; `undefined` when no such node exists. */
export function pathOf(pkg: Package, id: NodeId): string | undefined {
  return resolveById(pkg, id)?.path;
}

/**
 * Visits the package, then every round, theme and question in document order.
 */
export function walk(pkg: Package, visitor: (node: ResolvedNode) => void): void {
  visitor(packageVisit(pkg));

  for (const [roundIndex, round] of pkg.rounds.entries()) {
    visitor(roundVisit(round, roundIndex));

    for (const [themeIndex, theme] of round.themes.entries()) {
      visitor(themeVisit(theme, roundIndex, themeIndex));

      for (const [questionIndex, question] of theme.questions.entries()) {
        visitor(questionVisit(question, roundIndex, themeIndex, questionIndex));
      }
    }
  }
}
