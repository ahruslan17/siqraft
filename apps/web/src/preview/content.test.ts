import { describe, expect, it } from 'vitest';

import type { ContentItem } from '@siqraft/core';

import { contentItemsUpTo, groupContent, withoutDuplicateAnswerText } from './content.js';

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
