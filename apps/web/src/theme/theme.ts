import { readStorage, writeStorage } from '../lib/storage.js';

export const THEME_STORAGE_KEY = 'siqraft.theme';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const MODES: readonly ThemeMode[] = ['light', 'dark', 'system'];

export function isThemeMode(value: string | null | undefined): value is ThemeMode {
  return value !== null && value !== undefined && MODES.includes(value as ThemeMode);
}

export function readThemeMode(): ThemeMode {
  const stored = readStorage(THEME_STORAGE_KEY);
  return isThemeMode(stored) ? stored : 'system';
}

export function writeThemeMode(mode: ThemeMode): void {
  writeStorage(THEME_STORAGE_KEY, mode);
}

export function systemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  return mode === 'system' ? systemTheme() : mode;
}

/** Writes the resolved theme to `data-theme` on `<html>`, as the mockup does. */
export function applyTheme(mode: ThemeMode): void {
  document.documentElement.dataset['theme'] = resolveTheme(mode);
}

export function nextThemeMode(mode: ThemeMode): ThemeMode {
  switch (mode) {
    case 'light':
      return 'dark';
    case 'dark':
      return 'system';
    case 'system':
      return 'light';
  }
}
