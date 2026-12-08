import { describe, expect, it } from 'vitest';

import { isAllowedNavigation, isExternalBrowserUrl } from './navigation.js';

const ORIGIN = 'http://127.0.0.1:54321';

describe('isAllowedNavigation', () => {
  it('allows the local server origin with any path or fragment', () => {
    expect(isAllowedNavigation(`${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(isAllowedNavigation(`${ORIGIN}/assets/index.js`, ORIGIN)).toBe(true);
    expect(isAllowedNavigation(`${ORIGIN}/#token=x`, ORIGIN)).toBe(true);
  });

  it('rejects another port or host', () => {
    expect(isAllowedNavigation('http://127.0.0.1:54322/', ORIGIN)).toBe(false);
    expect(isAllowedNavigation('http://localhost:54321/', ORIGIN)).toBe(false);
    expect(isAllowedNavigation('http://example.com/', ORIGIN)).toBe(false);
  });

  it('rejects non-HTTP schemes and malformed URLs', () => {
    expect(isAllowedNavigation('https://127.0.0.1:54321/', ORIGIN)).toBe(false);
    expect(isAllowedNavigation('javascript:alert(1)', ORIGIN)).toBe(false);
    expect(isAllowedNavigation('not a url', ORIGIN)).toBe(false);
  });
});

describe('isExternalBrowserUrl', () => {
  it('accepts HTTP and HTTPS links only', () => {
    expect(isExternalBrowserUrl('https://example.com/docs')).toBe(true);
    expect(isExternalBrowserUrl('http://example.com')).toBe(true);
    expect(isExternalBrowserUrl('file:///etc/passwd')).toBe(false);
    expect(isExternalBrowserUrl('mailto:team@example.com')).toBe(false);
    expect(isExternalBrowserUrl('not a url')).toBe(false);
  });
});
