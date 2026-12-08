import { getDesktopPlatform } from '../lib/desktop.js';

/** Build identifiers injected by Vite (`define` in `vite.config.ts`, INV-R1). */
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

export const APP_VERSION = __APP_VERSION__;
/** Empty when the build did not set `SIQRAFT_COMMIT`; the UI then hides it. */
export const APP_COMMIT = __APP_COMMIT__;

export const GITHUB_URL = 'https://github.com/ahruslan17/siqraft';
export const ITCH_URL = 'https://ahruslan17.itch.io/siqraft';

/** The file is emitted by `make licenses` into `apps/web/public`. */
export const THIRD_PARTY_HREF = `${import.meta.env.BASE_URL}third-party.txt`;

/**
 * Header label: the app version plus the platform in the desktop build. The
 * browser has no preload, so it shows the version alone (INV-R1).
 */
export function versionLabel(): string {
  const platform = getDesktopPlatform();
  return platform === null ? `v${APP_VERSION}` : `v${APP_VERSION} · ${platform}`;
}
