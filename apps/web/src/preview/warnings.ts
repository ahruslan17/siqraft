import { QUESTION_TYPES, unescapeDataString } from '@siqraft/core';
import type { ContentItem, Issue, MediaCategory, PreviewScene, Severity } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { contentItemsUpTo, mediaSource } from './content.js';

/**
 * PV07 scene checks. These are preview warnings, not validator rules: they
 * depend on the screen, the game behaviour or the browser, so they live in the
 * web app and are localized through the `preview` i18n section. Validator
 * findings come from the last `doc.issues` and are shown next to them.
 */
export type PreviewWarningCode =
  | 'noRightAnswer'
  | 'missingMedia'
  | 'unsupportedQuestionType'
  | 'finalThemeUnplayable'
  | 'textOverflow'
  | 'htmlContent';

export interface PreviewWarning {
  readonly code: PreviewWarningCode;
  readonly severity: Severity;
  readonly nodeId: string;
  readonly params: Readonly<Record<string, string | number>>;
}

export interface PreviewWarningOptions {
  /** True when the on-screen text does not fit even at the minimum font size. */
  readonly textOverflow?: boolean;
}

/** Package-tree node shown by the current scene; `null` for a broken walk. */
export function sceneNodeId(pkg: PackageJson, scene: PreviewScene): string | null {
  switch (scene.kind) {
    case 'package':
      return pkg.id;
    case 'round':
    case 'table':
    case 'final':
      return pkg.rounds[scene.roundIndex]?.id ?? null;
    case 'theme':
      return pkg.rounds[scene.roundIndex]?.themes[scene.themeIndex]?.id ?? null;
    case 'question':
    case 'answer':
      return (
        pkg.rounds[scene.roundIndex]?.themes[scene.themeIndex]?.questions[scene.questionIndex]
          ?.id ?? null
      );
  }
}

function hasPackageMedia(pkg: PackageJson, category: MediaCategory, name: string): boolean {
  const entries = pkg.media[category];
  if (entries.some((entry) => entry.name === name)) {
    return true;
  }
  const decoded = unescapeDataString(name);
  return decoded !== name && entries.some((entry) => entry.name === decoded);
}

function mediaWarnings(
  pkg: PackageJson,
  items: readonly ContentItem[],
  nodeId: string,
): PreviewWarning[] {
  const warnings: PreviewWarning[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const source = mediaSource(item);
    if (source === null || source.kind !== 'local') {
      continue;
    }
    if (hasPackageMedia(pkg, source.category, source.name)) {
      continue;
    }
    const key = `${source.category}/${source.name}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    warnings.push({
      code: 'missingMedia',
      severity: 'error',
      nodeId,
      params: { name: source.name, category: source.category },
    });
  }

  return warnings;
}

function hasHtml(items: readonly ContentItem[]): boolean {
  return items.some((item) => item.type === 'html');
}

function answerHasNoRightAnswer(right: readonly string[]): boolean {
  return right.every((answer) => answer.trim() === '');
}

function questionWarnings(
  question: PackageJson['rounds'][number]['themes'][number]['questions'][number],
  items: readonly ContentItem[],
  options: PreviewWarningOptions,
): PreviewWarning[] {
  const warnings: PreviewWarning[] = [];

  if (answerHasNoRightAnswer(question.right)) {
    warnings.push({
      code: 'noRightAnswer',
      severity: 'warning',
      nodeId: question.id,
      params: {},
    });
  }

  if (!(QUESTION_TYPES as readonly string[]).includes(question.type) && question.script === null) {
    warnings.push({
      code: 'unsupportedQuestionType',
      severity: 'error',
      nodeId: question.id,
      params: { type: question.type },
    });
  }

  if (hasHtml(items)) {
    warnings.push({
      code: 'htmlContent',
      severity: 'warning',
      nodeId: question.id,
      params: {},
    });
  }

  if (options.textOverflow === true) {
    warnings.push({
      code: 'textOverflow',
      severity: 'warning',
      nodeId: question.id,
      params: {},
    });
  }

  return warnings;
}

function finalThemeWarnings(pkg: PackageJson, roundIndex: number): PreviewWarning[] {
  const round = pkg.rounds[roundIndex];
  if (round === undefined) {
    return [];
  }

  const warnings: PreviewWarning[] = [];
  for (const [themeIndex, theme] of round.themes.entries()) {
    if (theme.name.trim() !== '' && theme.questions.length > 0) {
      continue;
    }
    warnings.push({
      code: 'finalThemeUnplayable',
      severity: 'error',
      nodeId: theme.id,
      params: { name: theme.name.trim() === '' ? `#${String(themeIndex + 1)}` : theme.name },
    });
  }
  return warnings;
}

/**
 * Checks that depend on the current scene. The text-overflow check cannot be
 * measured outside the DOM, so the caller passes the result of `FitText`.
 */
export function previewSceneWarnings(
  pkg: PackageJson,
  scene: PreviewScene,
  options: PreviewWarningOptions = {},
): readonly PreviewWarning[] {
  switch (scene.kind) {
    case 'final':
      return finalThemeWarnings(pkg, scene.roundIndex);
    case 'question': {
      const question =
        pkg.rounds[scene.roundIndex]?.themes[scene.themeIndex]?.questions[scene.questionIndex];
      if (question === undefined) {
        return [];
      }
      const items = contentItemsUpTo(scene.steps, scene.steps.length - 1);
      return [
        ...questionWarnings(question, items, options),
        ...mediaWarnings(pkg, items, question.id),
      ];
    }
    case 'answer': {
      const question =
        pkg.rounds[scene.roundIndex]?.themes[scene.themeIndex]?.questions[scene.questionIndex];
      if (question === undefined) {
        return [];
      }
      const items = contentItemsUpTo(scene.steps, scene.steps.length - 1);
      const warnings: PreviewWarning[] = [];
      if (answerHasNoRightAnswer(question.right)) {
        warnings.push({
          code: 'noRightAnswer',
          severity: 'warning',
          nodeId: question.id,
          params: {},
        });
      }
      if (hasHtml(items)) {
        warnings.push({
          code: 'htmlContent',
          severity: 'warning',
          nodeId: question.id,
          params: {},
        });
      }
      if (options.textOverflow === true) {
        warnings.push({
          code: 'textOverflow',
          severity: 'warning',
          nodeId: question.id,
          params: {},
        });
      }
      return [...warnings, ...mediaWarnings(pkg, items, question.id)];
    }
    case 'package':
    case 'round':
    case 'table':
    case 'theme':
      return [];
  }
}

/** Validator finding → the scene check that says the same thing. */
const DUPLICATE_CODES: Readonly<Record<string, PreviewWarningCode>> = {
  'question.noRightAnswer': 'noRightAnswer',
  'question.unsupportedType': 'unsupportedQuestionType',
  'media.missing': 'missingMedia',
  'final.themeUnplayable': 'finalThemeUnplayable',
};

function repeatsSceneWarning(issue: Issue, warnings: readonly PreviewWarning[]): boolean {
  const code = DUPLICATE_CODES[issue.code];
  if (code === undefined) {
    return false;
  }
  return warnings.some((warning) => {
    if (warning.code !== code) {
      return false;
    }
    if (code !== 'missingMedia') {
      return true;
    }
    return (
      warning.params['name'] === issue.params['name'] &&
      warning.params['category'] === issue.params['category']
    );
  });
}

/**
 * The last `doc.issues` that belong to the current scene node. Findings the
 * scene checks already state are dropped, so the panel never shows the same
 * problem twice.
 */
export function previewNodeIssues(
  pkg: PackageJson,
  scene: PreviewScene,
  issues: readonly Issue[],
  warnings: readonly PreviewWarning[],
): readonly Issue[] {
  const nodeId = sceneNodeId(pkg, scene);
  if (nodeId === null) {
    return [];
  }
  return issues.filter((issue) => issue.nodeId === nodeId && !repeatsSceneWarning(issue, warnings));
}
