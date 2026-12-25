import type {
  ContentItem,
  Issue,
  OpCall,
  PackageInput,
  Param,
  Question,
  TreeNode,
} from '@siqraft/core';

/** One rendered row of the package tree, with the data keyboard navigation needs. */
export interface TreeRow {
  readonly node: TreeNode;
  readonly level: number;
  readonly parentId: string | null;
  readonly index: number;
  readonly siblings: number;
  readonly roundId: string | null;
  readonly themeId: string | null;
}

export interface TreeIndex {
  readonly rows: readonly TreeRow[];
  readonly byId: ReadonlyMap<string, TreeRow>;
  readonly byPath: ReadonlyMap<string, TreeRow>;
  /** Child ids for every container, including the package root. */
  readonly children: ReadonlyMap<string, readonly string[]>;
}

const EMPTY_INDEX: TreeIndex = {
  rows: [],
  byId: new Map(),
  byPath: new Map(),
  children: new Map(),
};

/**
 * Root label: the package name without a `.siq` suffix, or the localized
 * fallback when the package (and its file) has no name. The model keeps the
 * raw `name`; this only affects the caption.
 */
export function packageLabel(name: string, untitled: string): string {
  const label = name
    .trim()
    .replace(/\.siq$/iu, '')
    .trim();
  return label === '' ? untitled : label;
}

/** Flattens the `tree` query result (the package root is not rendered). */
export function buildIndex(tree: TreeNode | null): TreeIndex {
  if (tree === null) {
    return EMPTY_INDEX;
  }

  const rows: TreeRow[] = [];
  const byId = new Map<string, TreeRow>();
  const byPath = new Map<string, TreeRow>();
  const children = new Map<string, string[]>();

  const walk = (
    node: TreeNode,
    level: number,
    parentId: string | null,
    index: number,
    siblings: number,
    roundId: string | null,
    themeId: string | null,
  ): void => {
    const row: TreeRow = {
      node,
      level,
      parentId,
      index,
      siblings,
      roundId: node.kind === 'round' ? node.id : roundId,
      themeId: node.kind === 'theme' ? node.id : themeId,
    };
    rows.push(row);
    byId.set(node.id, row);
    byPath.set(node.path, row);
    children.set(
      node.id,
      node.children.map((child) => child.id),
    );

    node.children.forEach((child, childIndex) => {
      walk(child, level + 1, node.id, childIndex, node.children.length, row.roundId, row.themeId);
    });
  };

  walk(tree, 0, null, 0, 1, null, null);

  return { rows, byId, byPath, children };
}

/**
 * Rows visible with the current collapse state and search filter. The package
 * root stays in the index (its title is the column header) but never renders
 * as a row.
 */
export function visibleRows(
  index: TreeIndex,
  collapsed: ReadonlySet<string>,
  matchedIds: ReadonlySet<string> | null,
): TreeRow[] {
  if (matchedIds === null) {
    return index.rows.filter(
      (row) => row.node.kind !== 'package' && !hasCollapsedAncestor(row, collapsed, index),
    );
  }

  const included = matchedSubtree(index, matchedIds);
  return index.rows.filter(
    (row) =>
      row.node.kind !== 'package' &&
      included.has(row.node.id) &&
      !hasCollapsedAncestor(row, collapsed, index),
  );
}

function hasCollapsedAncestor(
  row: TreeRow,
  collapsed: ReadonlySet<string>,
  index: TreeIndex,
): boolean {
  let parentId = row.parentId;
  while (parentId !== null) {
    if (collapsed.has(parentId)) {
      return true;
    }
    const parent = index.byId.get(parentId);
    parentId = parent === undefined ? null : parent.parentId;
  }
  return false;
}

/**
 * Matches, their subtrees and their ancestors. A matched container shows its
 * contents so the search result is not an empty collapsed branch.
 */
function matchedSubtree(index: TreeIndex, matchedIds: ReadonlySet<string>): Set<string> {
  const included = new Set<string>();
  const include = (id: string): void => {
    included.add(id);
    for (const child of index.children.get(id) ?? []) {
      include(child);
    }
  };
  const includeAncestors = (id: string): void => {
    let parentId = index.byId.get(id)?.parentId ?? null;
    while (parentId !== null && !included.has(parentId)) {
      included.add(parentId);
      parentId = index.byId.get(parentId)?.parentId ?? null;
    }
  };

  for (const id of matchedIds) {
    if (index.byId.has(id)) {
      include(id);
      includeAncestors(id);
    }
  }
  return included;
}

/** Direct matches in tree order: what Enter cycles through. */
export function directMatches(
  index: TreeIndex,
  matchedIds: ReadonlySet<string> | null,
  rows: readonly TreeRow[],
): TreeRow[] {
  if (matchedIds === null) {
    return [];
  }
  const visible = new Set(rows.map((row) => row.node.id));
  return index.rows.filter((row) => matchedIds.has(row.node.id) && visible.has(row.node.id));
}

export interface HighlightPart {
  readonly text: string;
  readonly match: boolean;
}

/** Case-insensitive split of `text` around every `query` occurrence. */
export function highlightParts(text: string, query: string): HighlightPart[] {
  if (query === '') {
    return [{ text, match: false }];
  }

  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();
  const parts: HighlightPart[] = [];
  let from = 0;

  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) {
      if (from < text.length) {
        parts.push({ text: text.slice(from), match: false });
      }
      return parts.length === 0 ? [{ text, match: false }] : parts;
    }
    if (index > from) {
      parts.push({ text: text.slice(from, index), match: false });
    }
    parts.push({ text: text.slice(index, index + needle.length), match: true });
    from = index + needle.length;
  }
}

export interface IssueCount {
  readonly errors: number;
  readonly warnings: number;
}

/** Issue counts per node path, aggregated up to the ancestors. */
export function issueCounts(
  issues: readonly Issue[],
  index: TreeIndex,
): ReadonlyMap<string, IssueCount> {
  const counts = new Map<string, { errors: number; warnings: number }>();
  const bump = (path: string, severity: Issue['severity']): void => {
    const current = counts.get(path) ?? { errors: 0, warnings: 0 };
    counts.set(path, {
      errors: current.errors + (severity === 'error' ? 1 : 0),
      warnings: current.warnings + (severity === 'warning' ? 1 : 0),
    });
  };

  for (const issue of issues) {
    let row = index.byPath.get(issue.path);
    const seen = new Set<string>();
    while (row !== undefined && !seen.has(row.node.path)) {
      seen.add(row.node.path);
      bump(row.node.path, issue.severity);
      row = row.parentId === null ? undefined : index.byId.get(row.parentId);
    }
  }

  return counts;
}

export function findQuestion(pkg: PackageInput, id: string): Question | null {
  for (const round of pkg.rounds) {
    for (const theme of round.themes) {
      for (const question of theme.questions) {
        if (question.id === id) {
          return question;
        }
      }
    }
  }
  return null;
}

const CONTENT_TYPES = new Set(['text', 'image', 'audio', 'video', 'html']);
const PLACEMENTS = new Set(['screen', 'replic', 'background']);
const SECRET_TYPES = new Set(['secret', 'secretPublicPrice', 'secretNoQuestion']);
const THEME_TYPES = new Set(['secret', 'secretPublicPrice']);
const STAKE_TYPES = new Set(['stake', 'stakeAll']);
const SELECTION_MODES = new Set(['any', 'highest', 'allPossible', 'exceptCurrent']);
const STAKE_VISIBILITIES = new Set(['visible', 'hidden']);
const ANSWER_TYPES = new Set(['text', 'number', 'point', 'select']);

function param(question: Question, name: string): Param | undefined {
  return question.params.find((candidate) => candidate.name === name);
}

function simpleValue(question: Question, name: string): string | null {
  const found = param(question, name);
  return found !== undefined && found.kind === 'simple' ? found.value : null;
}

function optionTexts(question: Question): string[] {
  const found = param(question, 'answerOptions');
  if (found === undefined || found.kind !== 'group') {
    return [];
  }
  return found.params.flatMap((option) => {
    if (option.kind !== 'content') {
      return [];
    }
    return option.items
      .filter((item) => item.type === 'text')
      .map((item) => item.value)
      .slice(0, 1);
  });
}

function contentInput(item: ContentItem): Record<string, unknown> | null {
  if (!CONTENT_TYPES.has(item.type)) {
    return null;
  }
  const input: Record<string, unknown> = {
    type: item.type,
    value: item.value,
    durationMs: item.durationMs,
    waitForFinish: item.waitForFinish,
  };
  if (PLACEMENTS.has(item.placement)) {
    input['placement'] = item.placement;
  }
  if (item.type !== 'text' && !item.isRef) {
    if (!/^https?:\/\//iu.test(item.value)) {
      return null;
    }
    input['external'] = true;
  }
  return input;
}

function contentCalls(questionId: string, question: Question): OpCall[] {
  const calls: OpCall[] = [];
  const body = param(question, 'question');
  const answer = param(question, 'answer');

  if (body !== undefined && body.kind === 'content') {
    const items = body.items.map(contentInput).filter((item) => item !== null);
    calls.push({ op: 'question.setContent', params: { question: { id: questionId }, items } });
  }
  if (answer !== undefined && answer.kind === 'content') {
    const items = answer.items.map(contentInput).filter((item) => item !== null);
    calls.push({
      op: 'question.setAnswerContent',
      params: { question: { id: questionId }, items },
    });
  }
  return calls;
}

function answerCalls(questionId: string, question: Question): OpCall[] {
  const calls: OpCall[] = [];
  if (question.right.length > 0) {
    calls.push({
      op: 'question.setAnswers',
      params: {
        question: { id: questionId },
        right: [...question.right],
        wrong: [...question.wrong],
      },
    });
  }

  const answerType = simpleValue(question, 'answerType');
  if (answerType !== null && ANSWER_TYPES.has(answerType)) {
    const params: Record<string, unknown> = { question: { id: questionId }, answerType };
    if (answerType === 'select') {
      params['options'] = optionTexts(question);
    }
    if (answerType === 'number' || answerType === 'point') {
      const deviation = simpleValue(question, 'answerDeviation');
      if (deviation !== null && /^-?\d+$/u.test(deviation)) {
        params['deviation'] = Number(deviation);
      }
    }
    calls.push({ op: 'question.setAnswerType', params });
  }
  return calls;
}

function infoCall(questionId: string, question: Question): OpCall {
  return {
    op: 'question.setInfo',
    params: {
      node: { id: questionId },
      authors: [...question.info.authors],
      sources: [...question.info.sources],
      comments: question.info.comments,
      showmanComments: question.info.showmanComments,
    },
  };
}

function typeParamCall(questionId: string, question: Question): OpCall[] {
  const type = question.type;
  const params: Record<string, unknown> = { question: { id: questionId } };

  if (THEME_TYPES.has(type)) {
    const theme = simpleValue(question, 'theme');
    if (theme !== null) {
      params['theme'] = theme;
    }
  }
  if (SECRET_TYPES.has(type)) {
    const price = param(question, 'price');
    if (price !== undefined && price.kind === 'numberSet') {
      params['price'] = {
        minimum: price.minimum,
        maximum: price.maximum,
        step: price.step,
      };
    }
    const selectionMode = simpleValue(question, 'selectionMode');
    if (selectionMode !== null && SELECTION_MODES.has(selectionMode)) {
      params['selectionMode'] = selectionMode;
    }
  }
  if (type === 'forAll' && simpleValue(question, 'completionMode') === 'firstCorrect') {
    params['completionMode'] = 'firstCorrect';
  }
  if (STAKE_TYPES.has(type)) {
    const visibility = simpleValue(question, 'stakeVisibility');
    if (visibility !== null && STAKE_VISIBILITIES.has(visibility)) {
      params['stakeVisibility'] = visibility;
    }
  }

  return Object.keys(params).length > 1 ? [{ op: 'question.setTypeParams', params }] : [];
}

/**
 * Operations that copy everything the public C10 registry can express.
 * `core` has no `question.duplicate`, so the tree composes it from `question.add`
 * plus the set* operations. Scripts and unknown parameters cannot be copied.
 */
export function duplicateCalls(question: Question, questionId: string): OpCall[] {
  return [
    ...contentCalls(questionId, question),
    ...answerCalls(questionId, question),
    infoCall(questionId, question),
    ...typeParamCall(questionId, question),
  ];
}
