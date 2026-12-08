import type { MediaCategory } from '../../container/index.js';
import type { NodeRef } from '../../model/refs.js';
import type { ContentItem, Package, Param, Question } from '../../model/types.js';
import { nodeRef } from '../refs.js';

/** Media category a content item type refers to; `undefined` for non-media types. */
export function contentCategory(type: string): MediaCategory | undefined {
  switch (type) {
    case 'image':
      return 'Images';
    case 'audio':
      return 'Audio';
    case 'video':
      return 'Video';
    case 'html':
      return 'Html';
    default:
      return undefined;
  }
}

/** Visits every content item in a parameter tree, including nested groups. */
export function forEachContentItem(
  params: readonly Param[],
  visit: (item: ContentItem) => void,
): void {
  for (const param of params) {
    switch (param.kind) {
      case 'content':
        for (const item of param.items) {
          visit(item);
        }
        break;
      case 'group':
        forEachContentItem(param.params, visit);
        break;
      case 'simple':
      case 'numberSet':
        break;
    }
  }
}

function itemReferences(item: ContentItem, category: MediaCategory, name: string): boolean {
  return item.isRef && item.value === name && contentCategory(item.type) === category;
}

function questionReferences(question: Question, category: MediaCategory, name: string): boolean {
  let found = false;
  const visit = (item: ContentItem): void => {
    if (itemReferences(item, category, name)) {
      found = true;
    }
  };
  forEachContentItem(question.params, visit);
  for (const step of question.script ?? []) {
    forEachContentItem(step.params, visit);
  }
  return found;
}

/**
 * Canonical paths of the nodes that reference a media file, in document order.
 * The package logo is reported as an empty path, matching `media.list`.
 */
export function collectMediaUsagePaths(
  pkg: Package,
  category: MediaCategory,
  name: string,
): string[] {
  const paths: string[] = [];
  if (category === 'Images' && pkg.logo === `@${name}`) {
    paths.push('');
  }

  for (const [roundIndex, round] of pkg.rounds.entries()) {
    for (const [themeIndex, theme] of round.themes.entries()) {
      for (const [questionIndex, question] of theme.questions.entries()) {
        if (questionReferences(question, category, name)) {
          paths.push(`r${roundIndex + 1}.t${themeIndex + 1}.q${questionIndex + 1}`);
        }
      }
    }
  }

  return paths;
}

interface RewrittenParams {
  readonly params: readonly Param[];
  readonly changed: boolean;
}

function rewriteContentItems(
  items: readonly ContentItem[],
  category: MediaCategory,
  from: string,
  to: string,
): { readonly items: readonly ContentItem[]; readonly changed: boolean } {
  let changed = false;
  const next = items.map((item) => {
    if (!itemReferences(item, category, from)) {
      return item;
    }
    changed = true;
    return { ...item, value: to };
  });
  return { items: changed ? next : items, changed };
}

function rewriteParams(
  params: readonly Param[],
  category: MediaCategory,
  from: string,
  to: string,
): RewrittenParams {
  let changed = false;
  const next = params.map((param) => {
    if (param.kind === 'content') {
      const rewritten = rewriteContentItems(param.items, category, from, to);
      if (!rewritten.changed) {
        return param;
      }
      changed = true;
      return { ...param, items: rewritten.items };
    }
    if (param.kind === 'group') {
      const rewritten = rewriteParams(param.params, category, from, to);
      if (!rewritten.changed) {
        return param;
      }
      changed = true;
      return { ...param, params: rewritten.params };
    }
    return param;
  });
  return { params: changed ? next : params, changed };
}

function rewriteQuestion(
  question: Question,
  category: MediaCategory,
  from: string,
  to: string,
): Question {
  const rewrittenParams = rewriteParams(question.params, category, from, to);

  let script = question.script;
  if (question.script !== null) {
    let scriptChanged = false;
    const steps = question.script.map((step) => {
      const rewritten = rewriteParams(step.params, category, from, to);
      if (!rewritten.changed) {
        return step;
      }
      scriptChanged = true;
      return { ...step, params: rewritten.params };
    });
    if (scriptChanged) {
      script = steps;
    }
  }

  if (!rewrittenParams.changed && script === question.script) {
    return question;
  }
  return { ...question, params: rewrittenParams.params, script };
}

/**
 * Rewrites every media reference to `from` in question parameters and scripts of
 * `category` so that it points at `to`. Returns the touched question refs.
 */
export function rewritePackageMediaRefs(
  pkg: Package,
  category: MediaCategory,
  from: string,
  to: string,
): { readonly pkg: Package; readonly changedQuestions: NodeRef[] } {
  const changedQuestions: NodeRef[] = [];
  let roundsChanged = false;

  const rounds = pkg.rounds.map((round) => {
    let roundChanged = false;
    const themes = round.themes.map((theme) => {
      let themeChanged = false;
      const questions = theme.questions.map((question) => {
        const rewritten = rewriteQuestion(question, category, from, to);
        if (rewritten === question) {
          return question;
        }
        themeChanged = true;
        changedQuestions.push(nodeRef(question));
        return rewritten;
      });
      if (!themeChanged) {
        return theme;
      }
      roundChanged = true;
      return { ...theme, questions };
    });
    if (!roundChanged) {
      return round;
    }
    roundsChanged = true;
    return { ...round, themes };
  });

  return {
    pkg: roundsChanged ? { ...pkg, rounds } : pkg,
    changedQuestions,
  };
}
