import { describe, expect, it } from 'vitest';

import { fitFontSize, isClamped, MIN_FONT_SIZE } from './fit.js';

/** Fake metrics: width scales with the size, height with the wrapped lines. */
function measureFor(text: string, charsPerLineAtMax = 40) {
  return (fontSize: number) => {
    const width = 10 * fontSize;
    const charsPerLine = Math.max(1, Math.floor((charsPerLineAtMax * 40) / fontSize));
    const lines = Math.max(1, Math.ceil(text.length / charsPerLine));
    return { width, height: lines * fontSize * 1.2 };
  };
}

function options(text: string, availableWidth: number, availableHeight: number) {
  return {
    minFontSize: MIN_FONT_SIZE,
    maxFontSize: 64,
    availableWidth,
    availableHeight,
    measure: measureFor(text),
  };
}

describe('fitFontSize', () => {
  it('keeps the maximum size for short text', () => {
    const result = fitFontSize(options('Короткий вопрос', 2000, 600));
    expect(result).toEqual({ size: 64, overflow: false });
  });

  it('shrinks long text until it fits', () => {
    const result = fitFontSize(options('Слово '.repeat(120), 1180, 520));
    expect(result.overflow).toBe(false);
    expect(result.size).toBeLessThan(64);
    expect(result.size).toBeGreaterThanOrEqual(MIN_FONT_SIZE);

    const box = measureFor('Слово '.repeat(120))(result.size);
    expect(box.width).toBeLessThanOrEqual(1180.5);
    expect(box.height).toBeLessThanOrEqual(520.5);
  });

  it('returns the minimum size and overflow for text that cannot fit', () => {
    const result = fitFontSize(options('Очень длинный текст '.repeat(400), 400, 180));
    expect(result).toEqual({ size: MIN_FONT_SIZE, overflow: true });
  });

  it('never returns less than the minimum readable size', () => {
    const result = fitFontSize({
      ...options('Проверка', 100, 100),
      minFontSize: MIN_FONT_SIZE,
      maxFontSize: 40,
    });
    expect(result.size).toBeGreaterThanOrEqual(MIN_FONT_SIZE);
  });

  it('accepts a single available size', () => {
    const result = fitFontSize({
      ...options('Текст', 500, 500),
      minFontSize: 20,
      maxFontSize: 20,
    });
    expect(result).toEqual({ size: 20, overflow: false });
  });
});

describe('isClamped', () => {
  it('reports content taller than the visible box', () => {
    expect(isClamped(120, 76)).toBe(true);
    expect(isClamped(76, 76)).toBe(false);
  });

  it('ignores sub-pixel rounding', () => {
    expect(isClamped(76.5, 76)).toBe(false);
  });
});
