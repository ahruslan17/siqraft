import { describe, expect, it } from 'vitest';

import type { ContentItem } from '@siqraft/core';

import {
  contentItemsUpTo,
  externalUrl,
  groupContent,
  isBackgroundAudio,
  isStageMedia,
  mediaSource,
  withoutDuplicateAnswerText,
} from './content.js';

function item(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    type: 'text',
    value: 'Текст',
    isRef: false,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
    ...overrides,
  };
}

describe('groupContent', () => {
  it('separates screen text, host replics, media and background items', () => {
    const groups = groupContent([
      item({ value: 'Вопрос на сцене' }),
      item({ value: 'Реплика ведущего', placement: 'replic' }),
      item({ type: 'image', value: 'map.png', isRef: true }),
      item({ type: 'audio', value: 'theme.mp3', isRef: true, placement: 'background' }),
      item({ value: 'Фоновый текст', placement: 'background' }),
    ]);

    expect(groups.stageText).toBe('Вопрос на сцене');
    expect(groups.hostLines).toEqual(['Реплика ведущего']);
    expect(groups.media.map((entry) => entry.value)).toEqual(['map.png']);
    expect(groups.background.map((entry) => entry.value)).toEqual(['theme.mp3', 'Фоновый текст']);
  });

  it('joins several screen text items into one stage block', () => {
    const groups = groupContent([item({ value: 'Первая' }), item({ value: 'Вторая' })]);
    expect(groups.stageText).toBe('Первая\n\nВторая');
  });

  it('returns empty groups for a missing batch', () => {
    expect(groupContent([])).toEqual({
      stageText: '',
      hostLines: [],
      media: [],
      background: [],
    });
  });
});

describe('withoutDuplicateAnswerText', () => {
  it('drops the fallback text that repeats the correct answer', () => {
    const items = withoutDuplicateAnswerText(
      [item({ value: '  Санкт-Петербург ' })],
      'Санкт-Петербург',
    );
    expect(items).toEqual([]);
  });

  it('keeps different answer content', () => {
    const items = [item({ value: 'Карта Невы' }), item({ type: 'image', value: 'map.png' })];
    expect(withoutDuplicateAnswerText(items, 'Санкт-Петербург')).toEqual(items);
  });

  it('does nothing for an empty correct answer', () => {
    const items = [item({ value: '' })];
    expect(withoutDuplicateAnswerText(items, '')).toEqual(items);
  });
});

describe('mediaSource', () => {
  it('maps package references to their media category', () => {
    expect(mediaSource(item({ type: 'image', value: 'map.png', isRef: true }))).toEqual({
      kind: 'local',
      mediaKind: 'image',
      category: 'Images',
      name: 'map.png',
    });
    expect(mediaSource(item({ type: 'audio', value: 'theme.mp3', isRef: true }))).toMatchObject({
      kind: 'local',
      category: 'Audio',
    });
    expect(mediaSource(item({ type: 'video', value: 'clip.webm', isRef: true }))).toMatchObject({
      kind: 'local',
      category: 'Video',
    });
    expect(mediaSource(item({ type: 'html', value: 'page.html', isRef: true }))).toMatchObject({
      kind: 'local',
      category: 'Html',
    });
  });

  it('keeps only http(s) external links', () => {
    const external = mediaSource(
      item({ type: 'image', value: 'https://example.com/pic.png', isRef: false }),
    );
    expect(external).toEqual({
      kind: 'external',
      mediaKind: 'image',
      url: 'https://example.com/pic.png',
    });

    expect(
      mediaSource(item({ type: 'image', value: 'javascript:alert(1)', isRef: false })),
    ).toEqual({ kind: 'unavailable', mediaKind: 'image' });
    expect(mediaSource(item({ value: 'plain text', isRef: false }))).toBeNull();
  });

  it('treats a non-URL literal media item as unavailable', () => {
    expect(mediaSource(item({ type: 'image', value: 'map.png', isRef: false }))).toEqual({
      kind: 'unavailable',
      mediaKind: 'image',
    });
  });
});

describe('externalUrl', () => {
  it('rejects other schemes and malformed values', () => {
    expect(externalUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
    expect(externalUrl('http://example.com/a.png')).toBe('http://example.com/a.png');
    expect(externalUrl('javascript:alert(1)')).toBeNull();
    expect(externalUrl('not a url')).toBeNull();
  });
});

describe('isStageMedia', () => {
  it('puts local images and video on the stage', () => {
    expect(isStageMedia(item({ type: 'image', isRef: true }))).toBe(true);
    expect(isStageMedia(item({ type: 'video', isRef: true }))).toBe(true);
    expect(isStageMedia(item({ type: 'audio', isRef: true }))).toBe(false);
    expect(isStageMedia(item({ type: 'html', isRef: true }))).toBe(false);
  });

  it('shows external images but only links external video', () => {
    expect(
      isStageMedia(item({ type: 'image', value: 'https://example.com/a.png', isRef: false })),
    ).toBe(true);
    expect(
      isStageMedia(item({ type: 'video', value: 'https://example.com/a.webm', isRef: false })),
    ).toBe(false);
  });
});

describe('isBackgroundAudio', () => {
  it('matches only audio placed in the background', () => {
    expect(isBackgroundAudio(item({ type: 'audio', isRef: true, placement: 'background' }))).toBe(
      true,
    );
    expect(isBackgroundAudio(item({ type: 'audio', isRef: true }))).toBe(false);
    expect(isBackgroundAudio(item({ type: 'image', isRef: true, placement: 'background' }))).toBe(
      false,
    );
  });
});

describe('contentItemsUpTo', () => {
  const steps = [
    { kind: 'content', items: [item({ value: 'Первый шаг' })] },
    { kind: 'content', items: [item({ value: 'Второй шаг', waitForFinish: false })] },
    { kind: 'ask' },
  ];

  it('collects earlier batches for the ask step', () => {
    const items = contentItemsUpTo(steps, 2);
    expect(items.map((entry) => entry.value)).toEqual(['Первый шаг', 'Второй шаг']);
  });

  it('does not look past the current step', () => {
    const items = contentItemsUpTo(steps, 0);
    expect(items.map((entry) => entry.value)).toEqual(['Первый шаг']);
  });

  it('ignores badge and ask steps', () => {
    const mixed = [{ kind: 'badge' }, ...steps, { kind: 'content', items: [item()] }];
    expect(contentItemsUpTo(mixed, 1).map((entry) => entry.value)).toEqual(['Первый шаг']);
  });
});
