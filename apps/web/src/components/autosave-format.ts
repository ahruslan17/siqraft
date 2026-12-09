import type { Lang } from '../i18n/lang.js';
import type { MessageKey } from '../i18n/ru.js';
import type { AutosaveStatus } from '../store/store.js';

/** Tone of the header status, mapped to a CSS class by `AppHeader`. */
export type AutosaveTone = 'unsaved' | 'muted' | 'saving' | 'saved' | 'paused' | 'error';

export interface AutosaveTextView {
  readonly text: string;
  readonly tone: AutosaveTone;
}

export interface AutosaveHeaderState {
  readonly path: string | null;
  readonly dirty: boolean;
  readonly autosave: AutosaveStatus | null;
}

export interface AutosaveTextOptions {
  /** Autosave only exists with the server; the browser build cannot write files. */
  readonly available: boolean;
  readonly t: (key: MessageKey, params?: Record<string, string | number>) => string;
  /** Local clock, e.g. «12:03». */
  readonly formatTime: (date: Date) => string;
}

/** Local `чч:мм` for the saved-at marker (X21). */
export function formatClock(date: Date, lang: Lang): string {
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Header text for the document save state (X21). A pathless document gets the
 * «save it once» hint instead of «unsaved»: the recovery journal already holds
 * its operations, and autosave starts after the first save.
 */
export function autosaveTextView(
  state: AutosaveHeaderState,
  options: AutosaveTextOptions,
): AutosaveTextView | null {
  const { t, formatTime } = options;
  const autosave = state.autosave;

  if (state.path === null) {
    if (!options.available) {
      return state.dirty ? { text: t('unsaved'), tone: 'unsaved' } : null;
    }
    return { text: t('autosaveNoPath'), tone: 'muted' };
  }

  if (autosave !== null) {
    switch (autosave.status) {
      case 'paused':
        return { text: t('autosavePaused'), tone: 'paused' };
      case 'error':
        return {
          text: t('autosaveError', { message: autosave.message ?? '' }),
          tone: 'error',
        };
      case 'saving':
        return { text: t('autosaveSaving'), tone: 'saving' };
      case 'saved':
        if (autosave.at !== null) {
          return {
            text: t(autosave.hasErrors ? 'autosaveSavedErrors' : 'autosaveSaved', {
              time: formatTime(autosave.at),
            }),
            tone: 'saved',
          };
        }
        break;
    }
  }

  return state.dirty ? { text: t('unsaved'), tone: 'unsaved' } : null;
}
