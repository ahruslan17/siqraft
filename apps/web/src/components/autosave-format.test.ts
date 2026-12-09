// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import type { MessageParams } from '../i18n/lang.js';
import { formatMessage } from '../i18n/lang.js';
import { ru, type MessageKey } from '../i18n/ru.js';
import type { AutosaveStatus } from '../store/store.js';
import { autosaveTextView, formatClock } from './autosave-format.js';

const t = (key: MessageKey, params?: MessageParams): string => formatMessage(ru[key], params);
const formatTime = (): string => '12:03';

function status(patch: Partial<AutosaveStatus> = {}): AutosaveStatus {
  return {
    status: 'saved',
    at: new Date('2026-01-02T12:03:00.000Z'),
    hasErrors: false,
    message: null,
    ...patch,
  };
}

describe('autosaveTextView', () => {
  it('asks to save a pathless package once', () => {
    expect(
      autosaveTextView(
        { path: null, dirty: true, autosave: null },
        {
          available: true,
          t,
          formatTime,
        },
      ),
    ).toEqual({ text: 'Сохраните пакет — дальше он будет сохраняться сам', tone: 'muted' });
  });

  it('keeps the plain unsaved label in the browser build', () => {
    expect(
      autosaveTextView(
        { path: null, dirty: true, autosave: null },
        {
          available: false,
          t,
          formatTime,
        },
      ),
    ).toEqual({ text: 'не сохранено', tone: 'unsaved' });
    expect(
      autosaveTextView(
        { path: null, dirty: false, autosave: null },
        {
          available: false,
          t,
          formatTime,
        },
      ),
    ).toBeNull();
  });

  it('shows the saved time and the saved-with-errors state', () => {
    expect(
      autosaveTextView(
        { path: '/tmp/a.siq', dirty: false, autosave: status() },
        {
          available: true,
          t,
          formatTime,
        },
      ),
    ).toEqual({ text: 'Сохранено · 12:03', tone: 'saved' });
    expect(
      autosaveTextView(
        { path: '/tmp/a.siq', dirty: false, autosave: status({ hasErrors: true }) },
        { available: true, t, formatTime },
      ),
    ).toEqual({ text: 'Сохранено · есть ошибки · 12:03', tone: 'saved' });
  });

  it('reports saving, the external-change pause and write errors', () => {
    expect(
      autosaveTextView(
        { path: '/tmp/a.siq', dirty: true, autosave: status({ status: 'saving', at: null }) },
        { available: true, t, formatTime },
      ),
    ).toEqual({ text: 'Сохранение…', tone: 'saving' });

    expect(
      autosaveTextView(
        { path: '/tmp/a.siq', dirty: true, autosave: status({ status: 'paused' }) },
        { available: true, t, formatTime },
      ),
    ).toEqual({
      text: 'Автосохранение на паузе: файл изменён снаружи',
      tone: 'paused',
    });

    expect(
      autosaveTextView(
        {
          path: '/tmp/a.siq',
          dirty: true,
          autosave: status({ status: 'error', message: 'EACCES' }),
        },
        { available: true, t, formatTime },
      ),
    ).toEqual({ text: 'Ошибка сохранения: EACCES', tone: 'error' });
  });

  it('falls back to unsaved while autosave has no state yet', () => {
    expect(
      autosaveTextView(
        { path: '/tmp/a.siq', dirty: true, autosave: null },
        {
          available: true,
          t,
          formatTime,
        },
      ),
    ).toEqual({ text: 'не сохранено', tone: 'unsaved' });
  });
});

describe('formatClock', () => {
  it('formats a local time as чч:мм', () => {
    expect(formatClock(new Date(2026, 0, 2, 12, 3), 'ru')).toBe('12:03');
    expect(formatClock(new Date(Number.NaN), 'ru')).toBe('');
  });
});
