import type { ContentItem, Param, Question } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

export type AnswerType = 'text' | 'select' | 'number' | 'point';

export interface QuestionContext {
  readonly question: Question;
  readonly path: string;
  readonly roundName: string;
  readonly themeName: string;
}

/** Finds a question with the names of its round and theme, for the breadcrumb. */
export function findQuestionContext(pkg: PackageJson, id: string): QuestionContext | null {
  for (const [roundIndex, round] of pkg.rounds.entries()) {
    for (const [themeIndex, theme] of round.themes.entries()) {
      for (const [questionIndex, question] of theme.questions.entries()) {
        if (question.id === id) {
          return {
            question,
            path: `r${roundIndex + 1}.t${themeIndex + 1}.q${questionIndex + 1}`,
            roundName: round.name,
            themeName: theme.name,
          };
        }
      }
    }
  }
  return null;
}

/** Breadcrumb from the mockup: round name / theme name / price, not the path. */
export function questionBreadcrumb(context: QuestionContext): string {
  return [context.roundName, context.themeName, String(context.question.price)].join(' / ');
}

export function paramByName(question: Question, name: string): Param | undefined {
  return question.params.find((param) => param.name === name);
}

/** Effective answer type; `text` is the default and has no parameter. */
export function answerTypeOf(question: Question): AnswerType {
  const param = paramByName(question, 'answerType');
  if (param?.kind !== 'simple') {
    return 'text';
  }
  switch (param.value) {
    case 'select':
    case 'number':
    case 'point':
      return param.value;
    default:
      return 'text';
  }
}

/** `answerOptions` is a group whose items carry the choice labels. */
export function answerOptionsOf(question: Question): string[] {
  const param = paramByName(question, 'answerOptions');
  if (param?.kind !== 'group') {
    return [];
  }
  return param.params.map((option) =>
    option.kind === 'content' ? option.items.map((item) => item.value).join('') : '',
  );
}

/** Content items of the `question` parameter, in display order. */
export function questionContentItems(question: Question): readonly ContentItem[] {
  const param = paramByName(question, 'question');
  return param?.kind === 'content' ? param.items : [];
}

/**
 * Model items back to `question.setContent` input. Text stays literal; a media
 * reference keeps its name; a non-reference non-text value is an external URL.
 */
export function contentItemsInput(
  items: readonly ContentItem[],
): readonly Record<string, unknown>[] {
  return items.map((item) => ({
    type: item.type,
    value: item.value,
    placement: item.placement,
    durationMs: item.durationMs,
    waitForFinish: item.waitForFinish,
    ...(item.type !== 'text' && !item.isRef ? { external: true } : {}),
  }));
}

export function newTextItem(value: string): Record<string, unknown> {
  return { type: 'text', value };
}

/** Splits a comma or newline separated field into list values. */
export function splitList(value: string): string[] {
  return value
    .split(/[,\n]/u)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}
