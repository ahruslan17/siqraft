import { describe, expect, it } from 'vitest';

import {
  BOTTOM_THRESHOLD_PX,
  distanceFromBottom,
  isNearBottom,
  shouldShowJump,
  type ScrollMetrics,
} from './scroll.js';

function metrics(scrollTop: number, scrollHeight = 1000, clientHeight = 100): ScrollMetrics {
  return { scrollTop, scrollHeight, clientHeight };
}

describe('chat scroll helpers', () => {
  it('measures the gap to the end and never goes negative', () => {
    expect(distanceFromBottom(metrics(900))).toBe(0);
    expect(distanceFromBottom(metrics(600))).toBe(300);
    // Rounded sub-pixel offsets past the end still mean "at the bottom".
    expect(distanceFromBottom(metrics(901))).toBe(0);
  });

  it('treats the last 80 px as the bottom', () => {
    expect(BOTTOM_THRESHOLD_PX).toBe(80);
    expect(isNearBottom(metrics(900))).toBe(true);
    expect(isNearBottom(metrics(820))).toBe(true);
    expect(isNearBottom(metrics(819))).toBe(false);
    expect(isNearBottom(metrics(0))).toBe(false);
  });

  it('accepts a custom threshold', () => {
    expect(isNearBottom(metrics(700), 200)).toBe(true);
    expect(isNearBottom(metrics(699), 200)).toBe(false);
  });

  it('shows the jump button only when scrolled up in a scrollable feed', () => {
    expect(shouldShowJump(metrics(0))).toBe(true);
    expect(shouldShowJump(metrics(900))).toBe(false);
    // Content fits the viewport: nothing to jump to.
    expect(shouldShowJump(metrics(0, 100, 100))).toBe(false);
  });
});
