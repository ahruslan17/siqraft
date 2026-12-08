import type { MediaCategory } from '../container/index.js';
import type { ContentItem, Info, Param, Question } from '../model/index.js';

export type QuestionFlag = 'hasImage' | 'hasAudio' | 'hasVideo' | 'hasHtml' | 'special';

const QUESTION_FLAG_ORDER: readonly QuestionFlag[] = [
  'hasImage',
  'hasAudio',
  'hasVideo',
  'hasHtml',
  'special',
];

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

/** Media category that a content item type refers to (`text` has none). */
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

function paramTexts(params: readonly Param[]): string[] {
  const texts: string[] = [];

  for (const param of params) {
    switch (param.kind) {
      case 'simple':
        texts.push(param.value);
        break;
      case 'content':
        for (const item of param.items) {
          if (item.type === 'text') {
            texts.push(item.value);
          }
        }
        break;
      case 'group':
        texts.push(...paramTexts(param.params));
        break;
      case 'numberSet':
        break;
    }
  }

  return texts;
}

/**
 * Text of the question itself: the `question` parameter when present, otherwise
 * all parameter text. The script is not question text.
 */
export function questionText(question: Question): string {
  const preferred = question.params.filter((param) => param.name === 'question');
  const params = preferred.length > 0 ? preferred : question.params;

  return paramTexts(params).join('\n');
}

/** First 80 characters of the question text (C12). */
export function questionTitle(question: Question): string {
  return questionText(question).slice(0, 80);
}

export function questionFlags(question: Question): QuestionFlag[] {
  const found = new Set<QuestionFlag>();

  const visit = (item: ContentItem): void => {
    switch (item.type) {
      case 'image':
        found.add('hasImage');
        break;
      case 'audio':
        found.add('hasAudio');
        break;
      case 'video':
        found.add('hasVideo');
        break;
      case 'html':
        found.add('hasHtml');
        break;
      default:
        break;
    }
  };

  forEachContentItem(question.params, visit);
  for (const step of question.script ?? []) {
    forEachContentItem(step.params, visit);
  }

  if (question.type !== '') {
    found.add('special');
  }

  return QUESTION_FLAG_ORDER.filter((flag) => found.has(flag));
}

export function questionHasMedia(question: Question): boolean {
  return questionFlags(question).some((flag) => flag !== 'special');
}

/** Non-empty comment fields of an `Info` block. */
export function infoTexts(info: Info): string[] {
  return [info.comments, info.showmanComments].filter((text) => text !== '');
}
