import { useEffect } from 'react';

export type HistoryShortcut = 'undo' | 'redo';

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

/**
 * Maps Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y to document history.
 * Returns `null` when the event is not a history shortcut or when the focus is
 * in a text field: the browser keeps native undo while the field is being edited.
 */
export function historyShortcut(event: KeyboardEvent): HistoryShortcut | null {
  if (event.altKey || (!event.ctrlKey && !event.metaKey) || isTextEntryTarget(event.target)) {
    return null;
  }

  const key = event.key.toLowerCase();
  if (key === 'z') {
    return event.shiftKey ? 'redo' : 'undo';
  }
  if (key === 'y') {
    return 'redo';
  }
  return null;
}

/** Installs the document undo/redo hotkeys for as long as `enabled` is true. */
export function useHistoryHotkeys(undo: () => void, redo: () => void, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }

    const listener = (event: KeyboardEvent): void => {
      const shortcut = historyShortcut(event);
      if (shortcut === null) {
        return;
      }
      event.preventDefault();
      if (shortcut === 'undo') {
        undo();
      } else {
        redo();
      }
    };

    window.addEventListener('keydown', listener);
    return () => {
      window.removeEventListener('keydown', listener);
    };
  }, [enabled, redo, undo]);
}
