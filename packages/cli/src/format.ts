import {
  questionFlags,
  questionText,
  type Issue,
  type MediaListItem,
  type NodeGetResult,
  type PackageInfoResult,
  type SearchMatch,
  type StatsResult,
  type TreeNode,
} from '@siqraft/core';
import { messages, type Lang } from '@siqraft/commands';

function questionTypeLabel(type: string | undefined, lang: Lang): string {
  if (type === undefined || type === '') {
    return messages(lang).labels.regular;
  }
  return messages(lang).labels.questionTypes[type] ?? type;
}

function marker(label: string): string {
  return `[${label}]`;
}

function questionTypeMarker(type: string | undefined, lang: Lang): string {
  if (type === undefined || type === '') {
    return '';
  }
  return marker(questionTypeLabel(type, lang));
}

function roundTypeMarker(type: string | undefined, lang: Lang): string {
  return type === 'final' ? marker(messages(lang).labels.final) : '';
}

function flagMarkers(flags: readonly string[], lang: Lang): string {
  const labels = messages(lang).labels.flags;
  return flags
    .filter((flag) => flag !== 'special')
    .map((flag) => marker(labels[flag] ?? flag))
    .join(' ');
}

function appendParts(parts: readonly string[]): string {
  return parts.filter((part) => part !== '').join(' ');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function formatInfo(info: PackageInfoResult, lang: Lang): string {
  const m = messages(lang);
  const empty = m.labels.none;
  const media = Object.entries(info.counts.media)
    .map(([category, count]) => `${category} ${count.count} (${formatBytes(count.bytes)})`)
    .join(', ');
  const language = info.language === '' ? empty : info.language;
  const tags = info.tags.length === 0 ? empty : info.tags.join(', ');

  return [
    `${m.info.package} ${info.name}`,
    `${m.info.id} ${info.packageId === '' ? empty : info.packageId}`,
    `${m.info.version} ${info.version}`,
    `${m.info.difficulty} ${info.difficulty}`,
    `${m.info.language} ${language}`,
    `${m.info.date} ${info.date === '' ? empty : info.date}`,
    `${m.info.publisher} ${info.publisher === '' ? empty : info.publisher}`,
    `${m.info.tags} ${tags}`,
    m.info.counts(info.counts.rounds, info.counts.themes, info.counts.questions),
    `${m.info.media} ${media}`,
  ].join('\n');
}

function formatTreeNode(node: TreeNode, level: number, lang: Lang): string[] {
  const indent = '  '.repeat(level);
  const segment = node.path === '' ? '' : (node.path.split('.').at(-1) ?? '');

  switch (node.kind) {
    case 'package':
      return [
        node.title,
        ...node.children.flatMap((child) => formatTreeNode(child, level + 1, lang)),
      ];
    case 'round':
      return [
        `${indent}${appendParts([segment, node.title, roundTypeMarker(node.type, lang)])}`,
        ...node.children.flatMap((child) => formatTreeNode(child, level + 1, lang)),
      ];
    case 'theme':
      return [
        `${indent}${appendParts([segment, node.title])}`,
        ...node.children.flatMap((child) => formatTreeNode(child, level + 1, lang)),
      ];
    case 'question':
      return [
        `${indent}${appendParts([
          segment,
          String(node.price ?? ''),
          questionTypeMarker(node.type, lang),
          node.title,
          flagMarkers(node.flags, lang),
        ])}`,
      ];
  }
}

export function formatTree(tree: TreeNode, lang: Lang): string {
  return formatTreeNode(tree, 0, lang).join('\n');
}

export function formatNodeGet(result: NodeGetResult, lang: Lang): string {
  const m = messages(lang);
  const empty = m.labels.none;

  switch (result.kind) {
    case 'package': {
      const node = result.node;
      return [
        m.show.package(node.name, result.path),
        `${m.show.id} ${node.packageId === '' ? empty : node.packageId}`,
        `${m.show.difficulty} ${node.difficulty}`,
        `${m.show.rounds} ${String(node.rounds.length)}`,
        `${m.show.quality} ${node.quality ? m.labels.yes : m.labels.no}`,
      ].join('\n');
    }
    case 'round':
      return [
        m.show.round(result.path, result.node.name),
        `${m.show.type} ${result.node.type}`,
        `${m.show.themes} ${String(result.node.themes.length)}`,
      ].join('\n');
    case 'theme':
      return [
        m.show.theme(result.path, result.node.name),
        `${m.show.questions} ${String(result.node.questions.length)}`,
      ].join('\n');
    case 'question': {
      const node = result.node;
      const text = questionText(node);
      const type = questionTypeLabel(node.type, lang);
      const flags = flagMarkers(questionFlags(node), lang);

      return [
        m.show.question(result.path, node.price),
        `${m.show.type} ${type}${flags === '' ? '' : ` ${flags}`}`,
        `${m.show.text} ${text === '' ? empty : text}`,
        `${m.show.answer} ${node.right.filter((answer) => answer !== '').join('; ') || empty}`,
        `${m.show.wrong} ${node.wrong.filter((answer) => answer !== '').join('; ') || empty}`,
      ].join('\n');
    }
  }
}

export function formatSearch(matches: readonly SearchMatch[], lang: Lang): string {
  if (matches.length === 0) {
    return messages(lang).search.empty;
  }

  return matches.map((match) => `${match.path} [${match.field}] ${match.snippet}`).join('\n');
}

export function formatMedia(items: readonly MediaListItem[], lang: Lang): string {
  if (items.length === 0) {
    return messages(lang).media.empty;
  }

  return items
    .map((item) => {
      const used = item.usedBy.length === 0 ? messages(lang).media.unused : item.usedBy.join(', ');
      return `${item.category}/${item.name} (${formatBytes(item.size)}) — ${used}`;
    })
    .join('\n');
}

export function formatStats(stats: StatsResult, lang: Lang): string {
  const m = messages(lang);
  const prices =
    stats.pricesByRound.length === 0
      ? [m.stats.noRounds]
      : stats.pricesByRound.map((round) => {
          const values =
            round.prices.length === 0
              ? '-'
              : round.prices.map((price) => `${price.price} ×${price.count}`).join(', ');
          return `  ${round.path} ${round.title} (${round.type}): ${values}`;
        });
  const types =
    stats.questionTypes.length === 0
      ? [m.stats.noQuestions]
      : stats.questionTypes.map((entry) => {
          const type = questionTypeLabel(entry.type, lang);
          return `  ${type}: ${entry.count}`;
        });
  const emptyThemes =
    stats.emptyThemes.length === 0
      ? '-'
      : stats.emptyThemes.map((theme) => `${theme.path} ${theme.title}`).join(', ');

  return [
    m.stats.prices,
    ...prices,
    m.stats.types,
    ...types,
    m.stats.media(stats.media.withMedia, stats.media.questions, stats.media.ratio.toFixed(2)),
    `${m.stats.emptyThemes} ${emptyThemes}`,
    m.stats.averageText(stats.averageTextLength.toFixed(1)),
  ].join('\n');
}

function fillTemplate(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/gu, (whole, key: string) => {
    const value = params[key];
    return value === undefined ? whole : String(value);
  });
}

export interface IssueMessages {
  readonly [code: string]: string;
}

export function issueText(issue: Issue, issueMessages: IssueMessages): string {
  const template = issueMessages[issue.code] ?? issue.code;
  return fillTemplate(template, issue.params);
}

export function formatIssues(
  issues: readonly Issue[],
  issueMessages: IssueMessages,
  lang: Lang,
): string {
  const m = messages(lang);
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.length - errors;

  if (issues.length === 0) {
    return m.issues.none;
  }

  const lines = issues.map((issue) => {
    const severity = issue.severity === 'error' ? m.issues.error : m.issues.warning;
    const path = issue.path === '' ? m.issues.packagePath : issue.path;
    const text = issueText(issue, issueMessages);
    return `${path}: ${severity}: ${text}`;
  });

  return [...lines, m.issues.total(errors, warnings)].join('\n');
}
