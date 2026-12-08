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

const QUESTION_TYPE_LABELS: Readonly<Record<string, string>> = {
  stake: 'ставка',
  stakeAll: 'все ставки',
  secret: 'секрет',
  secretPublicPrice: 'секрет с открытой ценой',
  secretNoQuestion: 'секрет без вопроса',
  noRisk: 'без риска',
  forAll: 'для всех',
};

const FLAG_LABELS: Readonly<Record<string, string>> = {
  hasImage: 'изображение',
  hasAudio: 'аудио',
  hasVideo: 'видео',
  hasHtml: 'html',
};

function marker(label: string): string {
  return `[${label}]`;
}

function questionTypeMarker(type: string | undefined): string {
  if (type === undefined || type === '') {
    return '';
  }
  return marker(QUESTION_TYPE_LABELS[type] ?? type);
}

function roundTypeMarker(type: string | undefined): string {
  return type === 'final' ? marker('финал') : '';
}

function flagMarkers(flags: readonly string[]): string {
  return flags
    .filter((flag) => flag !== 'special')
    .map((flag) => marker(FLAG_LABELS[flag] ?? flag))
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

export function formatInfo(info: PackageInfoResult): string {
  const media = Object.entries(info.counts.media)
    .map(([category, count]) => `${category} ${count.count} (${formatBytes(count.bytes)})`)
    .join(', ');
  const language = info.language === '' ? '-' : info.language;
  const tags = info.tags.length === 0 ? '-' : info.tags.join(', ');

  return [
    `Пакет: ${info.name}`,
    `ID: ${info.packageId === '' ? '-' : info.packageId}`,
    `Версия: ${info.version}`,
    `Сложность: ${info.difficulty}`,
    `Язык: ${language}`,
    `Дата: ${info.date === '' ? '-' : info.date}`,
    `Издатель: ${info.publisher === '' ? '-' : info.publisher}`,
    `Теги: ${tags}`,
    `Раунды: ${info.counts.rounds}, темы: ${info.counts.themes}, вопросы: ${info.counts.questions}`,
    `Медиа: ${media}`,
  ].join('\n');
}

function formatTreeNode(node: TreeNode, level: number): string[] {
  const indent = '  '.repeat(level);
  const segment = node.path === '' ? '' : (node.path.split('.').at(-1) ?? '');

  switch (node.kind) {
    case 'package':
      return [node.title, ...node.children.flatMap((child) => formatTreeNode(child, level + 1))];
    case 'round':
      return [
        `${indent}${appendParts([segment, node.title, roundTypeMarker(node.type)])}`,
        ...node.children.flatMap((child) => formatTreeNode(child, level + 1)),
      ];
    case 'theme':
      return [
        `${indent}${appendParts([segment, node.title])}`,
        ...node.children.flatMap((child) => formatTreeNode(child, level + 1)),
      ];
    case 'question':
      return [
        `${indent}${appendParts([
          segment,
          String(node.price ?? ''),
          questionTypeMarker(node.type),
          node.title,
          flagMarkers(node.flags),
        ])}`,
      ];
  }
}

export function formatTree(tree: TreeNode): string {
  return formatTreeNode(tree, 0).join('\n');
}

export function formatNodeGet(result: NodeGetResult): string {
  switch (result.kind) {
    case 'package': {
      const node = result.node;
      return [
        `Пакет ${node.name} (${result.path === '' ? 'pkg' : result.path})`,
        `ID: ${node.packageId === '' ? '-' : node.packageId}`,
        `Сложность: ${node.difficulty}`,
        `Раунды: ${node.rounds.length}`,
        `Качество: ${node.quality ? 'да' : 'нет'}`,
      ].join('\n');
    }
    case 'round':
      return [
        `Раунд ${result.path}: ${result.node.name}`,
        `Тип: ${result.node.type}`,
        `Тем: ${result.node.themes.length}`,
      ].join('\n');
    case 'theme':
      return [
        `Тема ${result.path}: ${result.node.name}`,
        `Вопросов: ${result.node.questions.length}`,
      ].join('\n');
    case 'question': {
      const node = result.node;
      const text = questionText(node);
      const type = node.type === '' ? 'обычный' : (QUESTION_TYPE_LABELS[node.type] ?? node.type);
      const flags = flagMarkers(questionFlags(node));

      return [
        `Вопрос ${result.path}: ${node.price}`,
        `Тип: ${type}${flags === '' ? '' : ` ${flags}`}`,
        `Текст: ${text === '' ? '-' : text}`,
        `Ответ: ${node.right.filter((answer) => answer !== '').join('; ') || '-'}`,
        `Неверно: ${node.wrong.filter((answer) => answer !== '').join('; ') || '-'}`,
      ].join('\n');
    }
  }
}

export function formatSearch(matches: readonly SearchMatch[]): string {
  if (matches.length === 0) {
    return 'Совпадений нет.';
  }

  return matches.map((match) => `${match.path} [${match.field}] ${match.snippet}`).join('\n');
}

export function formatMedia(items: readonly MediaListItem[]): string {
  if (items.length === 0) {
    return 'Медиа нет.';
  }

  return items
    .map((item) => {
      const used = item.usedBy.length === 0 ? 'не используется' : item.usedBy.join(', ');
      return `${item.category}/${item.name} (${formatBytes(item.size)}) — ${used}`;
    })
    .join('\n');
}

export function formatStats(stats: StatsResult): string {
  const prices =
    stats.pricesByRound.length === 0
      ? ['  (нет раундов)']
      : stats.pricesByRound.map((round) => {
          const values =
            round.prices.length === 0
              ? '-'
              : round.prices.map((price) => `${price.price} ×${price.count}`).join(', ');
          return `  ${round.path} ${round.title} (${round.type}): ${values}`;
        });
  const types =
    stats.questionTypes.length === 0
      ? ['  (нет вопросов)']
      : stats.questionTypes.map((entry) => {
          const type =
            entry.type === '' ? 'обычный' : (QUESTION_TYPE_LABELS[entry.type] ?? entry.type);
          return `  ${type}: ${entry.count}`;
        });
  const emptyThemes =
    stats.emptyThemes.length === 0
      ? '-'
      : stats.emptyThemes.map((theme) => `${theme.path} ${theme.title}`).join(', ');

  return [
    'Цены по раундам:',
    ...prices,
    'Типы вопросов:',
    ...types,
    `Медиа: ${stats.media.withMedia}/${stats.media.questions} (${stats.media.ratio.toFixed(2)})`,
    `Пустые темы: ${emptyThemes}`,
    `Средняя длина текста: ${stats.averageTextLength.toFixed(1)}`,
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

export function issueText(issue: Issue, messages: IssueMessages): string {
  const template = messages[issue.code] ?? issue.code;
  return fillTemplate(template, issue.params);
}

export function formatIssues(
  issues: readonly Issue[],
  messages: IssueMessages,
  lang: 'ru' | 'en',
): string {
  const severity = {
    ru: { error: 'ошибка', warning: 'предупреждение' },
    en: { error: 'error', warning: 'warning' },
  }[lang];
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.length - errors;

  if (issues.length === 0) {
    return lang === 'ru' ? 'Ошибок нет.' : 'No issues.';
  }

  const packagePath = lang === 'ru' ? '(пакет)' : '(package)';
  const lines = issues.map(
    (issue) =>
      `${issue.path === '' ? packagePath : issue.path}: ${severity[issue.severity]}: ${issueText(issue, messages)}`,
  );

  return [
    ...lines,
    lang === 'ru'
      ? `Итого: ошибок ${errors}, предупреждений ${warnings}.`
      : `Total: ${errors} errors, ${warnings} warnings.`,
  ].join('\n');
}
