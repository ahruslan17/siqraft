import { useEffect, useRef, useState } from 'react';
import type { PackageJson } from '@siqraft/protocol';

import { useT } from '../i18n/index.js';
import type { ThemeMode } from '../theme/theme.js';
import ui from '../styles/ui.module.css';
import type { DocState } from '../store/store.js';
import { autosaveTextView, formatClock, type AutosaveTone } from './autosave-format.js';
import { Icon } from './Icon.js';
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

const AUTOSAVE_CLASSES: Partial<Record<AutosaveTone, string | undefined>> = {
  saving: styles.autosaveSaving,
  saved: styles.autosaveSaved,
  paused: styles.autosavePaused,
  error: styles.autosaveError,
};

export function AppHeader({
  doc,
  themeMode,
  canOpenFile,
  historyOpen,
  autosaveAvailable,
  onOpenFile,
  onSave,
  onUndo,
  onRedo,
  onToggleHistory,
  onValidate,
  onPreview,
  onToggleTheme,
  mediaActive,
  onMedia,
  onAbout,
  onSettings,
}: AppHeaderProps) {
  const { t, lang, count, issueText, setLang } = useT();
  const [previewMenu, setPreviewMenu] = useState(false);
  const previewMenuRef = useRef<HTMLDivElement>(null);
  const pkg = doc?.snapshot ?? null;
  const themeIcon = themeMode === 'dark' ? 'sun' : themeMode === 'light' ? 'moon' : 'monitor';
  const themeTitle = t('themeSwitch', { mode: t(THEME_MODES[themeMode]) });
  const autosave =
    doc === null
      ? null
      : autosaveTextView(doc, {
          available: autosaveAvailable,
          t,
          formatTime: (date) => formatClock(date, lang),
        });

  useEffect(() => {
    if (!previewMenu) {
      return;
    }
    const close = (event: Event): void => {
      if (previewMenuRef.current?.contains(event.target as Node) === true) {
        return;
      }
      setPreviewMenu(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setPreviewMenu(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [previewMenu]);

  const startPreview = (start: PreviewStart): void => {
    setPreviewMenu(false);
    onPreview(start);
  };

  return (
    <header className={styles.head}>
      <div className={styles.doc}>
        <div className={styles.title}>
          <Icon name="pack" size={15} />
          <span className={styles.name}>
            {pkg === null ? t('appName') : fileTitle(pkg, t('untitledPack'))}
          </span>
        </div>
        {pkg === null ? (
          <div className={styles.sub}>
            <span className={styles.hideNarrow}>{t('appVersion')}</span>
          </div>
        ) : (
          <div className={styles.sub}>
            {autosave === null ? null : autosave.tone === 'unsaved' ? (
              <span className={ui.dirty} data-testid="autosave-status">
                <span className={ui.dirtyDot} />
                {autosave.text}
              </span>
            ) : (
              <span
                className={`${styles.autosave} ${AUTOSAVE_CLASSES[autosave.tone] ?? ''}`}
                data-testid="autosave-status"
                title={autosave.text}
              >
                {autosave.text}
              </span>
            )}
            <span className={styles.hideNarrow}>
              {pkg.info.authors.length > 0 ? pkg.info.authors.join(', ') : t('noAuthor')}
            </span>
            <span className={styles.hideNarrow}>· {countsOf(pkg, count)}</span>
            {doc !== null && doc.issues.length > 0 ? (
              <span className={styles.issues} title={doc.issues.map(issueText).join('\n')}>
                <Icon name="alertCircle" size={12} />
                {t('issuesLabel', {
                  errors: doc.issues.filter((issue) => issue.severity === 'error').length,
                  warnings: doc.issues.filter((issue) => issue.severity === 'warning').length,
                })}
              </span>
            ) : null}
          </div>
        )}
      </div>

      <div className={styles.actions}>
        {pkg !== null ? (
          <div className={styles.historyActions}>
            <button
              type="button"
              className={ui.iconBtn}
              onClick={onUndo}
              disabled={doc?.canUndo !== true || doc?.busy === true}
              title={t('undoTitle')}
              aria-label={t('undo')}
              data-testid="undo-button"
            >
              <Icon name="undo" size={14} />
            </button>
            <button
              type="button"
              className={ui.iconBtn}
              onClick={onRedo}
              disabled={doc?.canRedo !== true || doc?.busy === true}
              title={t('redoTitle')}
              aria-label={t('redo')}
              data-testid="redo-button"
            >
              <Icon name="redo" size={14} />
            </button>
            <button
              type="button"
              className={`${ui.iconBtnBordered} ${historyOpen ? styles.historyActive : ''}`}
              onClick={onToggleHistory}
              title={t('historyTitle')}
              aria-label={t('history')}
              aria-pressed={historyOpen}
              data-testid="history-button"
            >
              <Icon name="clock" size={14} />
            </button>
          </div>
        ) : null}
        {pkg !== null && canOpenFile ? (
          <button type="button" className={ui.btn} onClick={onOpenFile}>
            <Icon name="folder" size={13} />
            {t('open')}
          </button>
        ) : null}
        {pkg !== null ? (
          <button type="button" className={ui.btn} onClick={onSave} disabled={doc?.busy === true}>
            <Icon name="save" size={13} />
            {t('save')}
          </button>
        ) : null}
        {pkg !== null ? (
          <button
            type="button"
            className={mediaActive ? ui.btnPrimary : ui.btn}
            onClick={onMedia}
            data-testid="show-media"
          >
            <Icon name="image" size={13} />
            {t('media')}
          </button>
        ) : null}
        <div className={styles.previewGroup} ref={previewMenuRef}>
          <button
            type="button"
            className={ui.btn}
            onClick={() => onPreview('node')}
            disabled={pkg === null}
            title={t('previewFromNode')}
            data-testid="preview-button"
          >
            <Icon name="layers" size={13} />
            {t('preview')}
          </button>
          <button
            type="button"
            className={`${ui.iconBtnBordered} ${styles.previewMore}`}
            onClick={() => setPreviewMenu((open) => !open)}
            disabled={pkg === null}
            title={t('previewStartMenu')}
            aria-label={t('previewStartMenu')}
            aria-haspopup="menu"
            aria-expanded={previewMenu}
            data-testid="preview-menu-button"
          >
            <Icon name="chevron" size={13} />
          </button>
          {previewMenu ? (
            <div className={styles.previewMenu} role="menu" aria-label={t('previewStartMenu')}>
              <button
                type="button"
                role="menuitem"
                className={styles.previewMenuItem}
                onClick={() => startPreview('node')}
                data-testid="preview-from-node"
              >
                {t('previewFromNode')}
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.previewMenuItem}
                onClick={() => startPreview('start')}
                data-testid="preview-from-start"
              >
                {t('previewFromStart')}
              </button>
            </div>
          ) : null}
        </div>
        {pkg !== null ? (
          <button
            type="button"
            className={ui.btnPrimary}
            onClick={onValidate}
            disabled={doc?.busy === true}
          >
            <Icon name="shieldCheck" size={13} />
            {t('check')}
          </button>
        ) : null}

        {pkg === null ? (
          <button type="button" className={ui.btn} onClick={onToggleTheme} title={themeTitle}>
            <Icon name={themeIcon} size={13} />
            {t('theme')}
          </button>
        ) : (
          <button
            type="button"
            className={ui.iconBtnBordered}
            onClick={onToggleTheme}
            title={themeTitle}
            aria-label={themeTitle}
          >
            <Icon name={themeIcon} size={14} />
          </button>
        )}

        <div className={ui.seg} role="group" aria-label={t('language')}>
          <button
            type="button"
            className={lang === 'ru' ? ui.isActive : ''}
            onClick={() => setLang('ru')}
          >
            RU
          </button>
          <button
            type="button"
            className={lang === 'en' ? ui.isActive : ''}
            onClick={() => setLang('en')}
          >
            EN
          </button>
        </div>

        <button
          type="button"
          className={ui.iconBtnBordered}
          onClick={onSettings}
          title={t('settingsOpen')}
          aria-label={t('settingsOpen')}
          data-testid="settings-open"
        >
          <Icon name="settings" size={14} />
        </button>

        <button
          type="button"
          className={ui.iconBtnBordered}
          onClick={onAbout}
          title={t('about')}
          aria-label={t('about')}
          data-testid="about-open"
        >
          <Icon name="info" size={14} />
        </button>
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
