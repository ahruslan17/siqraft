import { questionTitle, type Issue, type Question } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

const NODE_PATH = /^r(\d+)(?:\.t(\d+))?(?:\.q(\d+))?$/;

function questionLabel(question: Question): string {
  return question.price >= 0 ? String(question.price) : questionTitle(question);
}

/**
 * Resolves a validator path (`'', 'r1.t2.q3'`, `'Images/file.png'`) to a node
 * id. Package-level and media findings point at the package node.
 */
export function nodeIdAtPath(pkg: PackageJson, path: string): string | null {
  if (path === '') {
    return pkg.id;
  }
  const match = NODE_PATH.exec(path);
  if (match === null) {
    // Media paths are not nodes; the package itself is the closest target.
    return path.includes('/') ? pkg.id : null;
  }
  const round = pkg.rounds[Number(match[1]) - 1];
  if (round === undefined) {
    return null;
  }
  if (match[2] === undefined) {
    return round.id;
  }
  const theme = round.themes[Number(match[2]) - 1];
  if (theme === undefined) {
    return null;
  }
  if (match[3] === undefined) {
    return theme.id;
  }
  return theme.questions[Number(match[3]) - 1]?.id ?? null;
}

/** Human breadcrumb for a node path; `null` when the path is not a node. */
export function describePath(pkg: PackageJson, path: string): string | null {
  if (path === '') {
    return pkg.name;
  }
  const match = NODE_PATH.exec(path);
  if (match === null) {
    return null;
  }
  const round = pkg.rounds[Number(match[1]) - 1];
  if (round === undefined) {
    return path;
  }
  if (match[2] === undefined) {
    return round.name;
  }
  const theme = round.themes[Number(match[2]) - 1];
  if (theme === undefined) {
    return `${round.name} / ${path}`;
  }
  if (match[3] === undefined) {
    return `${round.name} / ${theme.name}`;
  }
  const question = theme.questions[Number(match[3]) - 1];
  if (question === undefined) {
    return `${round.name} / ${theme.name} / ${path}`;
  }
  return `${round.name} / ${theme.name} / ${questionLabel(question)}`;
}

/** The validator stores an XML field name in `params.field` when it has one. */
export function issueField(issue: Issue): string | null {
  const field = issue.params['field'];
  return typeof field === 'string' && field !== '' ? field : null;
}
