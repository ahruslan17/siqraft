import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Issue } from '@siqraft/core';

import { readStorage, writeStorage } from '../lib/storage.js';
import { en } from './en.js';
import { formatIssue } from './issues.js';
import { countKey, formatMessage, isLang, type Lang, type MessageParams } from './lang.js';
import { ru, type MessageKey } from './ru.js';

export const LANG_STORAGE_KEY = 'siqraft.lang';

const DICTIONARIES = { ru, en } as const;

export interface I18n {
  readonly lang: Lang;
  readonly t: (key: MessageKey, params?: MessageParams) => string;
  readonly count: (kind: 'round' | 'theme' | 'question', n: number) => string;
  readonly issueText: (issue: Issue) => string;
  readonly setLang: (lang: Lang) => void;
}

const I18nContext = createContext<I18n | null>(null);

function initialLang(): Lang {
  const stored = readStorage(LANG_STORAGE_KEY);
  if (isLang(stored)) {
    return stored;
  }
  const browser = typeof navigator === 'undefined' ? '' : navigator.language.toLowerCase();
  return browser.startsWith('ru') ? 'ru' : 'en';
}

export function I18nProvider({ children }: { readonly children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    writeStorage(LANG_STORAGE_KEY, lang);
  }, [lang]);

  const value = useMemo<I18n>(() => {
    const dictionary = DICTIONARIES[lang];
    const t = (key: MessageKey, params?: MessageParams): string =>
      formatMessage(dictionary[key], params);

    return {
      lang,
      t,
      count: (kind, n) => t(countKey(lang, kind, n)),
      issueText: (issue) => formatIssue(lang, issue),
      setLang: setLangState,
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): I18n {
  const value = useContext(I18nContext);
  if (value === null) {
    throw new Error('useT must be used inside I18nProvider');
  }
  return value;
}

export type { Lang, MessageKey };
