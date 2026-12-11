import type { ContentItem } from '@siqraft/core';

/**
 * PV05 content routing. SIGame places question content by its `placement`
 * attribute: `screen` goes to the big stage, `replic` is host speech shown as
 * a caption, `background` plays behind the scene (media is PV06). Unknown
 * non-text types keep their placeholder card.
 */
export interface ContentGroups {
  /** Screen text, joined with a blank line when a batch carries several items. */
  readonly stageText: string;
  readonly hostLines: readonly string[];
  readonly media: readonly ContentItem[];
  readonly background: readonly ContentItem[];
}

export function groupContent(items: readonly ContentItem[]): ContentGroups {
  const stage: string[] = [];
  const hostLines: string[] = [];
  const media: ContentItem[] = [];
  const background: ContentItem[] = [];

  for (const item of items) {
    if (item.placement === 'background') {
      background.push(item);
      continue;
    }
    if (item.type === 'text') {
      if (item.placement === 'replic') {
        hostLines.push(item.value);
      } else {
        stage.push(item.value);
      }
      continue;
    }
    media.push(item);
  }

  return { stageText: stage.join('\n\n'), hostLines, media, background };
}

function normalized(value: string): string {
  return value.trim();
}

/**
 * The model appends a fallback `answer` text equal to `right[0]` when the
 * question has no `answer` parameter. Showing it again duplicates the big
 * correct answer, so identical text items are dropped from the answer extras.
 */
export function withoutDuplicateAnswerText(
  items: readonly ContentItem[],
  right: string,
): readonly ContentItem[] {
  const answer = normalized(right);
  if (answer === '') {
    return items;
  }
  return items.filter((item) => !(item.type === 'text' && normalized(item.value) === answer));
}

export interface ContentStepLike {
  readonly kind: string;
  readonly items?: readonly ContentItem[] | undefined;
}

/**
 * Content shown up to `stepIndex`: the game does not clear the table between
 * `ShowContent` batches, so earlier screen text and media stay while the next
 * batch is added. The ask step therefore shows the question that was asked.
 */
export function contentItemsUpTo(
  steps: readonly ContentStepLike[],
  stepIndex: number,
): readonly ContentItem[] {
  const items: ContentItem[] = [];
  const last = Math.min(stepIndex, steps.length - 1);
  for (let index = 0; index <= last; index += 1) {
    const step = steps[index];
    if (step?.kind === 'content' && step.items !== undefined) {
      items.push(...step.items);
    }
  }
  return items;
}
