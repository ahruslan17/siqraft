/**
 * Navigation is restricted to the local server origin. Everything else either
 * never loads in the window or is handed to the system browser.
 */
export function isAllowedNavigation(target: string, origin: string): boolean {
  try {
    const url = new URL(target);
    const allowed = new URL(origin);
    return url.protocol === 'http:' && url.origin === allowed.origin;
  } catch {
    return false;
  }
}

/** URLs that may be passed to the system browser. */
export function isExternalBrowserUrl(target: string): boolean {
  try {
    const url = new URL(target);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
