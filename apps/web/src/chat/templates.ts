import type { Lang } from '../i18n/lang.js';
import type { MessageKey } from '../i18n/ru.js';

/** Quick tasks above the composer (A08). The id also names the MCP prompt. */
export type QuickTaskId =
  'generateTheme' | 'checkFacts' | 'findDuplicates' | 'balanceDifficulty' | 'importFromText';

export interface QuickTaskTemplate {
  readonly id: QuickTaskId;
  readonly labelKey: MessageKey;
  /** Skill the filled prompt asks the agent to load (H05). */
  readonly skill: string;
  readonly ru: string;
  readonly en: string;
}

export interface TemplateNode {
  readonly title: string;
  readonly path: string;
}

export const QUICK_TASKS: readonly QuickTaskTemplate[] = [
  {
    id: 'generateTheme',
    labelKey: 'qtTheme',
    skill: 'generate-theme',
    ru: 'Сгенерируй тему для {node}: 5 вопросов с растущей ценой, один правильный ответ на вопрос и источник для каждого факта. Покажи план и добавь тему через инструменты.',
    en: 'Generate a theme for {node}: five questions with growing prices, exactly one right answer per question and a source for every fact. Show the plan, then add the theme through the tools.',
  },
  {
    id: 'checkFacts',
    labelKey: 'qtFacts',
    skill: 'check-facts',
    ru: 'Проверь факты в {node}: найди неверные, спорные и неподтверждённые утверждения. Ничего не меняй, перечисли проблемы с путями и источниками.',
    en: 'Check the facts in {node}: find wrong, ambiguous and unsourced claims. Do not change anything yet; list the problems with paths and sources.',
  },
  {
    id: 'findDuplicates',
    labelKey: 'qtDupes',
    skill: 'find-duplicates',
    ru: 'Найди дубли и почти-дубли в {node}: одинаковые ответы, формулировки или факты. Покажи пары с путями и предложи исправление.',
    en: 'Find duplicates and near-duplicates in {node}: the same answer, wording or fact. Show pairs with paths and propose a fix.',
  },
  {
    id: 'balanceDifficulty',
    labelKey: 'qtBalance',
    skill: 'balance-difficulty',
    ru: 'Выровняй сложность и цены в {node}: сложные вопросы дороже простых, цены не повторяются внутри темы. Покажи план правок и примени его.',
    en: 'Balance difficulty and prices in {node}: harder questions cost more and prices do not repeat inside one theme. Show the plan and apply it.',
  },
  {
    id: 'importFromText',
    labelKey: 'qtImport',
    skill: 'import-text',
    ru: 'Импортируй вопросы из текста, который я вставлю ниже, в {node}: сохрани факты, раздели материал на темы и вопросы без домыслов, укажи источники.',
    en: 'Import questions from the text I paste below into {node}: keep the facts, split the material into themes and questions without guessing, and cite the sources.',
  },
];

function nodeText(node: TemplateNode | null | undefined, lang: Lang): string {
  if (node === null || node === undefined || node.title.trim() === '') {
    return lang === 'ru' ? 'весь пакет' : 'the whole package';
  }
  const title = node.title.trim();
  return node.path === '' ? `«${title}»` : `«${title}» (${node.path})`;
}

/** Fills a quick task for the selected node; the button only fills the input. */
export function quickTaskText(
  id: QuickTaskId,
  lang: Lang,
  node: TemplateNode | null | undefined,
): string {
  const template = QUICK_TASKS.find((task) => task.id === id);
  if (template === undefined) {
    return '';
  }
  const text = template[lang].replaceAll('{node}', nodeText(node, lang));
  const skill =
    lang === 'ru' ? `Используй скилл ${template.skill}` : `Use the skill ${template.skill}`;
  return `${skill}: ${text}`;
}
