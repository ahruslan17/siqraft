import { describe, expect, it } from 'vitest';

import { isPathInside } from './session-path.js';

describe('isPathInside', () => {
  it('accepts the session folder itself and files below it', () => {
    expect(isPathInside('/data/sessions/s1', '/data/sessions/s1', 'linux')).toBe(true);
    expect(isPathInside('/data/sessions/s1', '/data/sessions/s1/media/a.png', 'linux')).toBe(true);
  });

  it('rejects siblings, parent traversal and absolute siblings on POSIX', () => {
    expect(isPathInside('/data/sessions/s1', '/data/sessions/s2/a.png', 'linux')).toBe(false);
    expect(isPathInside('/data/sessions/s1', '/data/sessions/s1/../s2/a.png', 'linux')).toBe(false);
    expect(isPathInside('/data/sessions/s1', '/etc/passwd', 'linux')).toBe(false);
  });

  it('keeps POSIX comparisons case-sensitive', () => {
    expect(isPathInside('/data/sessions/ABC', '/data/sessions/abc/a.png', 'linux')).toBe(false);
  });

  it('folds case on Windows so the same session folder matches', () => {
    expect(
      isPathInside('C:\\Data\\Sessions\\ABC', 'c:\\data\\sessions\\abc\\Media\\a.png', 'win32'),
    ).toBe(true);
  });

  it('still rejects paths outside the session folder on Windows', () => {
    expect(isPathInside('C:\\Data\\Sessions\\ABC', 'C:\\Data\\Sessions\\XYZ\\a.png', 'win32')).toBe(
      false,
    );
    expect(isPathInside('C:\\Data\\Sessions\\ABC', 'D:\\Data\\a.png', 'win32')).toBe(false);
    expect(
      isPathInside('C:\\Data\\Sessions\\ABC', 'C:\\Data\\Sessions\\ABC\\..\\..\\Windows', 'win32'),
    ).toBe(false);
  });
});
