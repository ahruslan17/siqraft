import type { ContentItem, Param, Question } from '@siqraft/core';

export type AnswerType = 'text' | 'select' | 'number' | 'point';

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

function contentItemsOf(question: Question, name: 'question' | 'answer'): readonly ContentItem[] {
  const param = paramByName(question, name);
  return param?.kind === 'content' ? param.items : [];
}

/** Content items of the `question` parameter, in display order. */
export function questionContentItems(question: Question): readonly ContentItem[] {
  return contentItemsOf(question, 'question');
}

/** Content items of the `answer` parameter (shown after the answer). */
export function answerContentItems(question: Question): readonly ContentItem[] {
  return contentItemsOf(question, 'answer');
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
