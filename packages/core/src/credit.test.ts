import { describe, expect, it } from 'vitest';

import {
  CREDIT_BLOCK_EN,
  CREDIT_BLOCK_RU,
  applyCredit,
  creditBlockFor,
  hasCredit,
  isEditedCredit,
  removeCredit,
  syncCreditLanguage,
} from './credit.js';

describe('credit blocks', () => {
  it('uses the owner decision text: two lines, no https://', () => {
    expect(CREDIT_BLOCK_RU).toBe(
      'Сделано в Siqraft — github.com/ahruslan17/siqraft\nПоддержать: boosty.to/ahruslan17',
    );
    expect(CREDIT_BLOCK_EN).toBe(
      'Made with Siqraft — github.com/ahruslan17/siqraft\nSupport: boosty.to/ahruslan17',
    );
  });

  it('picks RU for ru and ru-* languages, EN otherwise', () => {
    for (const language of ['ru', 'ru-RU', 'RU', 'Ru-ru']) {
      expect(creditBlockFor(language), language).toBe(CREDIT_BLOCK_RU);
    }
    for (const language of ['', 'en', 'en-US', 'russian', 'uk-UA']) {
      expect(creditBlockFor(language), language).toBe(CREDIT_BLOCK_EN);
    }
  });
});

describe('hasCredit / isEditedCredit', () => {
  it('detects exact blocks only', () => {
    expect(hasCredit('user')).toBe(false);
    expect(hasCredit(`user\n\n${CREDIT_BLOCK_RU}`)).toBe(true);
    expect(hasCredit(CREDIT_BLOCK_EN)).toBe(true);
  });

  it('treats a marker line with an edited body as user text', () => {
    const edited = 'Сделано в Siqraft — мой текст';
    expect(hasCredit(edited)).toBe(false);
    expect(isEditedCredit(edited)).toBe(true);
    expect(isEditedCredit('Made with Siqraft: support us')).toBe(true);
    expect(isEditedCredit('Сделано в Siqraft')).toBe(true);
    expect(isEditedCredit('user')).toBe(false);
    expect(isEditedCredit(`user\n\n${CREDIT_BLOCK_RU}`)).toBe(false);
  });
});

describe('applyCredit', () => {
  it('returns the block alone for empty comments', () => {
    expect(applyCredit('', 'ru')).toBe(CREDIT_BLOCK_RU);
    expect(applyCredit('', 'en')).toBe(CREDIT_BLOCK_EN);
  });

  it('appends the block at the end after exactly one blank line', () => {
    expect(applyCredit('user', 'ru')).toBe(`user\n\n${CREDIT_BLOCK_RU}`);
    expect(applyCredit('user\n\n', 'en')).toBe(`user\n\n${CREDIT_BLOCK_EN}`);
  });

  it('is idempotent and does not accumulate blank lines', () => {
    const once = applyCredit('user', 'ru');
    expect(applyCredit(once, 'ru')).toBe(once);
    expect(applyCredit(applyCredit('', 'en'), 'en')).toBe(CREDIT_BLOCK_EN);
  });

  it('replaces a stale exact block with the current language block', () => {
    const text = `user\n\n${CREDIT_BLOCK_RU}`;
    expect(applyCredit(text, 'en')).toBe(`user\n\n${CREDIT_BLOCK_EN}`);
    expect(applyCredit(text, 'ru')).toBe(text);
  });

  it('collapses duplicate exact blocks into one', () => {
    const text = `${CREDIT_BLOCK_RU}\n\n${CREDIT_BLOCK_EN}\n\n${CREDIT_BLOCK_RU}`;
    expect(applyCredit(text, 'ru')).toBe(CREDIT_BLOCK_RU);
  });

  it('never removes or duplicates a hand-edited block', () => {
    const edited = `user\n\nСделано в Siqraft — мой текст`;
    expect(applyCredit(edited, 'ru')).toBe(edited);
    expect(applyCredit(applyCredit(edited, 'en'), 'ru')).toBe(edited);
  });
});

describe('removeCredit', () => {
  it('keeps user text before and after the block', () => {
    expect(removeCredit(`user\n\n${CREDIT_BLOCK_RU}`)).toBe('user');
    expect(removeCredit(`${CREDIT_BLOCK_RU}\n\nuser`)).toBe('user');
    expect(removeCredit(`a\n\n${CREDIT_BLOCK_RU}\n\nb`)).toBe('a\n\nb');
  });

  it('removes both language blocks and leaves the text intact', () => {
    const text = `a\n\n${CREDIT_BLOCK_RU}\n\nb\n\n${CREDIT_BLOCK_EN}\n\nc`;
    expect(removeCredit(text)).toBe('a\n\nb\n\nc');
  });

  it('returns an empty string for a block-only comment', () => {
    expect(removeCredit(CREDIT_BLOCK_RU)).toBe('');
    expect(removeCredit(`\n\n${CREDIT_BLOCK_EN}\n\n`)).toBe('');
  });

  it('leaves hand-edited text untouched', () => {
    const edited = `user\n\nMade with Siqraft — my own line`;
    expect(removeCredit(edited)).toBe(edited);
  });

  it('is the inverse of applyCredit for user text', () => {
    for (const text of ['', 'user', 'line one\nline two', 'user\n\ntail']) {
      const added = applyCredit(text, 'ru');
      const removed = removeCredit(added);
      expect(removed).toBe(text.replace(/\n+$/u, ''));
    }
  });
});

describe('syncCreditLanguage', () => {
  it('replaces an exact block in place', () => {
    expect(syncCreditLanguage(`user\n\n${CREDIT_BLOCK_RU}`, 'en')).toBe(
      `user\n\n${CREDIT_BLOCK_EN}`,
    );
  });

  it('does not add a block when there is none', () => {
    expect(syncCreditLanguage('user', 'ru')).toBe('user');
  });

  it('does not touch a hand-edited block', () => {
    const edited = `user\n\nСделано в Siqraft — мой текст`;
    expect(syncCreditLanguage(edited, 'en')).toBe(edited);
  });
});
