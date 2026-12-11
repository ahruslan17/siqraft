/**
 * PV05 auto-fit for stage text. The game shrinks the question/answer text to
 * fit the available box and never scrolls; the same rule is applied here.
 * Font sizes are whole pixels, so the search is deterministic and testable
 * without a DOM: the caller supplies a measure callback.
 */

/** Smallest size the preview still considers readable. PV07 warns below it. */
export const MIN_FONT_SIZE = 18;

/** Sub-pixel rounding tolerance for box measurements. */
const CLAMP_TOLERANCE = 1;

/**
 * PV07: a line-clamped box (the text+image stage heading) reports its full
 * content height through `scrollHeight`; anything above the visible
 * `clientHeight` means the author's text is cut off.
 */
export function isClamped(scrollHeight: number, clientHeight: number): boolean {
  return scrollHeight > clientHeight + CLAMP_TOLERANCE;
}

export interface TextMeasure {
  (fontSize: number): { readonly width: number; readonly height: number };
}

export interface FitTextOptions {
  readonly minFontSize: number;
  readonly maxFontSize: number;
  readonly availableWidth: number;
  readonly availableHeight: number;
  readonly measure: TextMeasure;
}

export interface FitTextResult {
  /** Largest whole-pixel font size that fits, clamped to the minimum. */
  readonly size: number;
  /** True when even the minimum size does not fit; the caller may warn. */
  readonly overflow: boolean;
}

const TOLERANCE = 0.5;

/**
 * Largest font size between `minFontSize` and `maxFontSize` whose measured
 * box fits `availableWidth × availableHeight`. Returns the minimum with
 * `overflow: true` when nothing fits, so text is always readable (clipped by
 * the caller) and PV07 can warn about it.
 */
export function fitFontSize(options: FitTextOptions): FitTextResult {
  const { minFontSize, maxFontSize, availableWidth, availableHeight, measure } = options;

  const fits = (size: number): boolean => {
    const box = measure(size);
    return box.width <= availableWidth + TOLERANCE && box.height <= availableHeight + TOLERANCE;
  };

  if (maxFontSize <= minFontSize) {
    return { size: minFontSize, overflow: !fits(minFontSize) };
  }

  if (fits(maxFontSize)) {
    return { size: maxFontSize, overflow: false };
  }

  if (!fits(minFontSize)) {
    return { size: minFontSize, overflow: true };
  }

  let low = minFontSize;
  let high = maxFontSize - 1;
  let best = minFontSize;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle)) {
      best = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return { size: best, overflow: false };
}
