import { useEffect, useState } from 'react';

import {
  applyTheme,
  readThemeMode,
  resolveTheme,
  writeThemeMode,
  type ThemeMode,
} from './theme.js';

/** Applies the theme to `<html>` and keeps it in sync with the system setting. */
export function useThemeMode(): readonly [ThemeMode, (mode: ThemeMode) => void] {
  const [mode, setMode] = useState<ThemeMode>(readThemeMode);

  useEffect(() => {
    applyTheme(mode);
    writeThemeMode(mode);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'system' || typeof window.matchMedia !== 'function') {
      return;
    }
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => {
      applyTheme(resolveTheme('system'));
    };
    query.addEventListener('change', onChange);
    return () => {
      query.removeEventListener('change', onChange);
    };
  }, [mode]);

  return [mode, setMode] as const;
}
