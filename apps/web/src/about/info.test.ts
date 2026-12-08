// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { en } from '../i18n/en.js';
import { ru } from '../i18n/ru.js';
import { APP_VERSION, versionLabel } from './info.js';

const rootPackage = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
  readonly version: string;
};

afterEach(() => {
  delete (window as { siqraftDesktop?: unknown }).siqraftDesktop;
});

describe('About version', () => {
  it('matches the root package.json version in the UI', () => {
    expect(APP_VERSION).toBe(rootPackage.version);
    expect(ru.appVersion).toBe(`v${rootPackage.version}`);
    expect(en.appVersion).toBe(`v${rootPackage.version}`);
  });

  it('shows no platform in the browser', () => {
    expect(versionLabel()).toBe(`v${rootPackage.version}`);
  });

  it('appends the platform supplied by the preload in the desktop build', () => {
    Object.defineProperty(window, 'siqraftDesktop', {
      configurable: true,
      value: { platform: 'Windows' },
    });

    expect(versionLabel()).toBe(`v${rootPackage.version} · Windows`);
  });
});
