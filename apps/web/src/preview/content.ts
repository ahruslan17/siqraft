import type { ContentItem, MediaCategory } from '@siqraft/core';

import { categoryForType } from '../media/media-utils.js';

/**
 * PV05 content routing. SIGame places question content by its `placement`
 * attribute: `screen` goes to the big stage, `replic` is host speech shown as
 * a caption, `background` plays behind the scene (PV06). Unknown non-text
 * types keep their placeholder card.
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

/** Media kinds the preview renders itself; everything else keeps a card. */
export type MediaKind = 'image' | 'audio' | 'video' | 'html';

export interface LocalMediaSource {
  readonly kind: 'local';
  readonly mediaKind: MediaKind;
  readonly category: MediaCategory;
  readonly name: string;
}

export interface ExternalMediaSource {
  readonly kind: 'external';
  readonly mediaKind: MediaKind;
  readonly url: string;
}

/** A non-text item that is neither a package file nor an http(s) link. */
export interface UnavailableMediaSource {
  readonly kind: 'unavailable';
  readonly mediaKind: MediaKind;
}

export type MediaSource = LocalMediaSource | ExternalMediaSource | UnavailableMediaSource;

export function mediaKind(item: ContentItem): MediaKind | null {
  switch (item.type) {
    case 'image':
      return 'image';
    case 'audio':
    case 'sound':
      return 'audio';
    case 'video':
      return 'video';
    case 'html':
      return 'html';
    default:
      return null;
  }
}

/** Only `http(s)` links are kept; other schemes are never rendered or linked. */
export function externalUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * `isRef: true` items load through `media.get`. External links are stored with
 * `isRef: false` (question.setContent `external: true`), and anything else
 * non-text has nothing readable to show.
 */
export function mediaSource(item: ContentItem): MediaSource | null {
  const kind = mediaKind(item);
  if (kind === null) {
    return null;
  }
  if (item.isRef) {
    const category = categoryForType(item.type);
    return category === undefined
      ? { kind: 'unavailable', mediaKind: kind }
      : { kind: 'local', mediaKind: kind, category, name: item.value };
  }
  const url = externalUrl(item.value);
  return url === null
    ? { kind: 'unavailable', mediaKind: kind }
    : { kind: 'external', mediaKind: kind, url };
}

/**
 * Images and videos take the content area like the game does; sound and HTML
 * stay compact cards, and external videos are linked instead of embedded.
 */
export function isStageMedia(item: ContentItem): boolean {
  const source = mediaSource(item);
  if (source === null) {
    return false;
  }
  if (source.kind === 'external') {
    return source.mediaKind === 'image';
  }
  return source.mediaKind === 'image' || source.mediaKind === 'video';
}

export function isBackgroundAudio(item: ContentItem): boolean {
  return item.placement === 'background' && mediaKind(item) === 'audio';
}
