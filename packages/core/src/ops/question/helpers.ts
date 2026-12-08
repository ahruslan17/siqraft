import { unescapeDataString, type MediaCategory } from '../../container/index.js';
import type { ContentItem, Package, Param, Question } from '../../model/types.js';
import { OpError } from '../errors.js';
import { replaceAt, withTheme } from '../mutate.js';
import { nodeIndex, nodeRef } from '../refs.js';
import type { OpResult } from '../types.js';

/** Model-shaped helpers shared by the question content operations. */

export function textItem(value: string): ContentItem {
  return {
    type: 'text',
    value,
    isRef: false,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}

export function contentParam(name: string, items: readonly ContentItem[]): Param {
  return { name, isRef: false, kind: 'content', items: [...items] };
}

export function simpleParam(name: string, value: string): Param {
  return { name, isRef: false, kind: 'simple', value };
}

export function numberSetParam(
  name: string,
  minimum: number,
  maximum: number,
  step: number,
): Param {
  return { name, isRef: false, kind: 'numberSet', minimum, maximum, step };
}

/**
 * Replaces every parameter with `name` by a single `param` (or removes them all
 * when `param` is `null`). The new value keeps the position of the first old
 * occurrence so repeated edits do not reorder the parameter list.
 */
export function replaceParam(params: readonly Param[], name: string, param: Param | null): Param[] {
  const index = params.findIndex((candidate) => candidate.name === name);
  const rest = params.filter((candidate) => candidate.name !== name);
  if (param === null) {
    return rest;
  }
  if (index === -1) {
    return [...rest, param];
  }
  const before = params.slice(0, index).filter((candidate) => candidate.name !== name).length;
  return [...rest.slice(0, before), param, ...rest.slice(before)];
}

export function removeParams(params: readonly Param[], names: ReadonlySet<string>): Param[] {
  return params.filter((param) => !names.has(param.name));
}

/**
 * Media category for a content item type. Mirrors the mapping the validator
 * uses; `text` has no category (content-xml.md §5).
 */
const MEDIA_CATEGORY_BY_TYPE: Readonly<Record<string, MediaCategory>> = {
  image: 'Images',
  audio: 'Audio',
  video: 'Video',
  html: 'Html',
};

export function mediaCategory(type: string): MediaCategory | undefined {
  return MEDIA_CATEGORY_BY_TYPE[type];
}

/** Same lookup rules as the validator: exact name, then the unescaped one. */
export function hasMedia(pkg: Package, category: MediaCategory, name: string): boolean {
  const entries = pkg.media[category];
  if (entries.some((entry) => entry.name === name)) {
    return true;
  }
  const decoded = unescapeDataString(name);
  return decoded !== name && entries.some((entry) => entry.name === decoded);
}

type ResolvedQuestion = { readonly node: Question; readonly indices: readonly number[] };

export function withQuestion(pkg: Package, resolved: ResolvedQuestion, next: Question): Package {
  const roundIndex = nodeIndex(resolved, 0);
  const themeIndex = nodeIndex(resolved, 1);
  const questionIndex = nodeIndex(resolved, 2);
  const round = pkg.rounds[roundIndex];
  const theme = round?.themes[themeIndex];
  if (round === undefined || theme === undefined) {
    throw new OpError('node.notFound', 'Resolved node disappeared during the operation');
  }
  return withTheme(pkg, roundIndex, themeIndex, {
    ...theme,
    questions: replaceAt(theme.questions, questionIndex, next),
  });
}

/**
 * Replaces the whole question node. The inverse is the internal
 * `_question.set`, which carries the complete old subtree, so any partial edit
 * stays reversible without the inverse having to describe its own semantics.
 */
export function replaceQuestion(
  pkg: Package,
  resolved: ResolvedQuestion,
  next: Question,
): OpResult {
  return {
    pkg: withQuestion(pkg, resolved, next),
    inverse: {
      op: '_question.set',
      params: { question: nodeRef(resolved.node), value: resolved.node },
    },
    changed: [nodeRef(resolved.node)],
  };
}
