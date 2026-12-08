// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { getDesktopApi, getDesktopPlatform } from './desktop.js';

afterEach(() => {
  delete (window as { siqraftDesktop?: unknown }).siqraftDesktop;
});

describe('desktop platform', () => {
  it('is absent in the browser', () => {
    expect(getDesktopApi()).toBeNull();
    expect(getDesktopPlatform()).toBeNull();
  });

  it('comes from the preload in the desktop build', () => {
    Object.defineProperty(window, 'siqraftDesktop', {
      configurable: true,
      value: { platform: 'macOS' },
    });

    expect(getDesktopPlatform()).toBe('macOS');
  });
});
