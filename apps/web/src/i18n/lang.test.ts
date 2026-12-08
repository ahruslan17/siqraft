import { describe, expect, it } from 'vitest';

import { formatIssue } from './issues.js';
import { countKey, formatMessage } from './lang.js';

describe('i18n', () => {
  it('fills placeholders and leaves unknown ones intact', () => {
    expect(formatMessage('Hello, {name}!', { name: 'Ruslan' })).toBe('Hello, Ruslan!');
    expect(formatMessage('{missing}', {})).toBe('{missing}');
  });

  it('uses Russian plural rules', () => {
    expect(countKey('ru', 'question', 1)).toBe('questionOne');
    expect(countKey('ru', 'question', 3)).toBe('questionFew');
    expect(countKey('ru', 'question', 11)).toBe('questionMany');
    expect(countKey('ru', 'question', 21)).toBe('questionOne');
  });

  it('uses the English one/other forms', () => {
    expect(countKey('en', 'theme', 1)).toBe('themeOne');
    expect(countKey('en', 'theme', 2)).toBe('themeMany');
  });

  it('renders validator messages from core tables', () => {
    const issue = {
      code: 'theme.duplicatePrice',
      severity: 'warning' as const,
      path: 'r1.t1',
      params: { price: 300, count: 2 },
    };

    expect(formatIssue('ru', issue)).toContain('Цена 300');
    expect(formatIssue('en', issue)).toContain('Price 300');
  });
});
