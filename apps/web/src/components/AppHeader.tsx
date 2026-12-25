import { useRef, useState } from 'react';
import type { PackageJson } from '@siqraft/protocol';

import { useT } from '../i18n/index.js';
import type { ThemeMode } from '../theme/theme.js';
import ui from '../styles/ui.module.css';
import type { DocState } from '../store/store.js';
import { autosaveTextView, formatClock } from './autosave-format.js';
import { Icon } from './Icon.js';
import { Menu, type MenuEntry } from './Menu.js';
import styles from './AppHeader.module.css';

/** PV03: the split button starts from the selected node or from the package top. */
export type PreviewStart = 'node' | 'start';

export interface AppHeaderProps {
  readonly doc: DocState | null;
  readonly themeMode: ThemeMode;
  readonly canOpenFile: boolean;
  readonly historyOpen: boolean;
  /** X21: the server owns the file, so autosave is possible. */
  readonly autosaveAvailable: boolean;
  readonly onOpenFile: () => void;
  readonly onSave: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onToggleHistory: () => void;
  readonly chatOpen: boolean;
  readonly onToggleChat: () => void;
  readonly onValidate: () => void;
  readonly onPreview: (start: PreviewStart) => void;
  readonly onToggleTheme: () => void;
  readonly mediaActive: boolean;
  readonly onMedia: () => void;
  readonly onAbout: () => void;
  readonly onSettings: () => void;
}

function fileTitle(pkg: PackageJson, fallback: string): string {
  const name = pkg.name.trim() === '' ? fallback : pkg.name;
  return name.toLowerCase().endsWith('.siq') ? name : `${name}.siq`;
}

function counts(pkg: PackageJson): { rounds: number; themes: number; questions: number } {
  let themes = 0;
  let questions = 0;
  for (const round of pkg.rounds) {
    themes += round.themes.length;
    for (const theme of round.themes) {
      questions += theme.questions.length;
    }
  }
  return { rounds: pkg.rounds.length, themes, questions };
}

const THEME_MODES: Record<ThemeMode, 'themeLight' | 'themeDark' | 'themeSystem'> = {
  light: 'themeLight',
  dark: 'themeDark',
  system: 'themeSystem',
};

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  return /mac/i.test(navigator.platform || navigator.userAgent);
}

/** Adds a separator only between non-empty menu sections. */
function joinSections(sections: readonly (readonly MenuEntry[])[]): readonly MenuEntry[] {
  const entries: MenuEntry[] = [];
  for (const section of sections) {
    if (section.length === 0) {
      continue;
    }
    if (entries.length > 0) {
      entries.push({ separator: true });
    }
    entries.push(...section);
  }
  return entries;
}

export function AppHeader({
  doc,
  themeMode,
  canOpenFile,
  autosaveAvailable,
  onOpenFile,
  onSave,
  onUndo,
  onRedo,
  onToggleHistory,
  chatOpen,
  onToggleChat,
  onValidate,
  onPreview,
  onToggleTheme,
  onMedia,
  onAbout,
  onSettings,
}: AppHeaderProps) {
  const { t, lang, count, setLang } = useT();
  const [previewMenu, setPreviewMenu] = useState(false);
  const [moreMenu, setMoreMenu] = useState(false);
  const previewMenuRef = useRef<HTMLButtonElement>(null);
  const moreMenuRef = useRef<HTMLButtonElement>(null);
  const pkg = doc?.snapshot ?? null;
  const mod = isMacPlatform() ? '⌘' : 'Ctrl';
  const themeTitle = t('themeSwitch', { mode: t(THEME_MODES[themeMode]) });
  const autosave =
    doc === null
      ? null
      : autosaveTextView(doc, {
          available: autosaveAvailable,
          t,
          formatTime: (date) => formatClock(date, lang),
        });

  const startPreview = (start: PreviewStart): void => {
    setPreviewMenu(false);
    onPreview(start);
  };

  const previewEntries: readonly MenuEntry[] = [
    {
      id: 'preview-from-node',
      label: t('previewFromNode'),
      testId: 'preview-from-node',
      onSelect: () => startPreview('node'),
    },
    {
      id: 'preview-from-start',
      label: t('previewFromStart'),
      testId: 'preview-from-start',
      onSelect: () => startPreview('start'),
    },
  ];

  const moreEntries = joinSections([
    [
      ...(pkg !== null && canOpenFile
        ? [
            {
              id: 'open',
              label: t('open'),
              testId: 'open-button',
              onSelect: onOpenFile,
            } satisfies MenuEntry,
          ]
        : []),
      ...(pkg !== null
        ? [
            {
              id: 'save',
              label: t('save'),
              shortcut: `${mod}+S`,
              disabled: doc?.busy === true,
              testId: 'save-button',
              onSelect: onSave,
            } satisfies MenuEntry,
          ]
        : []),
    ],
    pkg === null
      ? []
      : [
          {
            id: 'undo',
            label: t('undo'),
            shortcut: `${mod}+Z`,
            disabled: doc?.canUndo !== true || doc?.busy === true,
            testId: 'undo-button',
            onSelect: onUndo,
          },
          {
            id: 'redo',
            label: t('redo'),
            shortcut: `${mod}+Y`,
            disabled: doc?.canRedo !== true || doc?.busy === true,
            testId: 'redo-button',
            onSelect: onRedo,
          },
          {
            id: 'history',
            label: t('history'),
            testId: 'history-button',
            onSelect: onToggleHistory,
          },
          {
            id: 'media',
            label: t('media'),
            testId: 'show-media',
            onSelect: onMedia,
          },
        ],
    [
      {
        id: 'theme',
        label: themeTitle,
        testId: 'theme-toggle',
        onSelect: onToggleTheme,
      },
      {
        id: 'language',
        label: t('languageSwitch', { lang: lang.toUpperCase() }),
        testId: 'language-toggle',
        onSelect: () => setLang(lang === 'ru' ? 'en' : 'ru'),
      },
      {
        id: 'settings',
        label: t('settings'),
        testId: 'settings-open',
        onSelect: onSettings,
      },
      {
        id: 'about',
        label: t('about'),
        testId: 'about-open',
        onSelect: onAbout,
      },
    ],
  ]);

  return (
    <header className={styles.head}>
      <div className={styles.doc}>
        <span className={styles.mark}>
          <Icon name="pack" size={18} />
        </span>
        <span className={styles.name} title={pkg === null ? t('appVersion') : countsOf(pkg, count)}>
          {pkg === null ? t('appName') : fileTitle(pkg, t('untitledPack'))}
        </span>
        {pkg === null ? null : (
          <span
            className={`${styles.saveDot} ${doc?.dirty === true ? '' : styles.saveDotHidden}`}
            data-testid="autosave-status"
            title={autosave?.text}
          />
        )}
      </div>

      <div className={styles.actions}>
        {pkg !== null ? (
          <div className={styles.previewGroup}>
            <button
              type="button"
              className={ui.btnGhost}
              onClick={() => onPreview('node')}
              title={t('previewFromNode')}
              data-testid="preview-button"
            >
              {t('preview')}
            </button>
            <button
              type="button"
              className={`${ui.iconBtn} ${styles.previewMore}`}
              onClick={() => setPreviewMenu((open) => !open)}
              title={t('previewStartMenu')}
              aria-label={t('previewStartMenu')}
              aria-haspopup="menu"
              aria-expanded={previewMenu}
              data-testid="preview-menu-button"
              ref={previewMenuRef}
            >
              <Icon name="chevron" size={14} />
            </button>
            <Menu
              open={previewMenu}
              anchorRef={previewMenuRef}
              items={previewEntries}
              onClose={() => setPreviewMenu(false)}
              ariaLabel={t('previewStartMenu')}
            />
          </div>
        ) : null}
        {pkg !== null ? (
          <button
            type="button"
            className={ui.btnPrimary}
            onClick={onValidate}
            disabled={doc?.busy === true}
          >
            {t('check')}
          </button>
        ) : null}
        {doc !== null && !chatOpen ? (
          <button
            type="button"
            className={`${ui.iconBtn} ${styles.chatToggle}`}
            onClick={onToggleChat}
            title={t('agent')}
            aria-label={t('expand')}
            data-testid="chat-expand"
          >
            <Icon name="chat" size={15} />
          </button>
        ) : null}
        <button
          type="button"
          className={ui.iconBtn}
          onClick={() => setMoreMenu((open) => !open)}
          title={t('moreActions')}
          aria-label={t('moreActions')}
          aria-haspopup="menu"
          aria-expanded={moreMenu}
          data-testid="header-more"
          ref={moreMenuRef}
        >
          <Icon name="moreHorizontal" size={16} />
        </button>
        <Menu
          open={moreMenu}
          anchorRef={moreMenuRef}
          items={moreEntries}
          onClose={() => setMoreMenu(false)}
          ariaLabel={t('moreActions')}
          testId="header-more-menu"
        />
      </div>
    </header>
  );
}

function countsOf(pkg: PackageJson, count: ReturnType<typeof useT>['count']): string {
  const totals = counts(pkg);
  return [
    `${totals.rounds} ${count('round', totals.rounds)}`,
    `${totals.themes} ${count('theme', totals.themes)}`,
    `${totals.questions} ${count('question', totals.questions)}`,
  ].join(' · ');
}
