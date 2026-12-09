// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { en } from '../i18n/en.js';
import { formatMessage } from '../i18n/lang.js';
import { ru } from '../i18n/ru.js';
import { formatRecoveryTime, recoveryChanges } from './recovery-format.js';

const tRu = (key: keyof typeof ru, params?: Record<string, string | number>): string =>
  formatMessage(ru[key], params);
const tEn = (key: keyof typeof en, params?: Record<string, string | number>): string =>
  formatMessage(en[key], params);

describe('recovery banner formatting', () => {
  it('shows today and yesterday with the time, older dates in full', () => {
    const now = new Date(2026, 11, 10, 12, 0);
    const today = new Date(2026, 11, 10, 0, 51).toISOString();
    const yesterday = new Date(2026, 11, 9, 18, 20).toISOString();
    const older = new Date(2026, 11, 1, 9, 5).toISOString();

    expect(formatRecoveryTime(today, 'сегодня', 'вчера', now)).toBe('сегодня, 00:51');
    expect(formatRecoveryTime(yesterday, 'сегодня', 'вчера', now)).toBe('вчера, 18:20');
    expect(formatRecoveryTime(older, 'сегодня', 'вчера', now)).toBe('01.12.2026, 09:05');
  });

  it('pluralizes Russian changes (1/2-4/5-20/21)', () => {
    expect(recoveryChanges(tRu, 'ru', 1)).toBe('1 правка');
    expect(recoveryChanges(tRu, 'ru', 2)).toBe('2 правки');
    expect(recoveryChanges(tRu, 'ru', 4)).toBe('4 правки');
    expect(recoveryChanges(tRu, 'ru', 5)).toBe('5 правок');
    expect(recoveryChanges(tRu, 'ru', 11)).toBe('11 правок');
    expect(recoveryChanges(tRu, 'ru', 21)).toBe('21 правка');
    expect(recoveryChanges(tRu, 'ru', 22)).toBe('22 правки');
  });

  it('uses one/other for English changes', () => {
    expect(recoveryChanges(tEn, 'en', 1)).toBe('1 change');
    expect(recoveryChanges(tEn, 'en', 2)).toBe('2 changes');
    expect(recoveryChanges(tEn, 'en', 5)).toBe('5 changes');
  });
});
