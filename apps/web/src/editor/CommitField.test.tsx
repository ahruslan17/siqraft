// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CREDIT_BLOCK_EN } from '@siqraft/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CommitField } from './CommitField.js';

afterEach(() => {
  cleanup();
});

/**
 * CIFIX-0.2.4: the first edit of an opened package adds the credit block, so
 * the comment field can receive a new model value while the user is typing.
 * That external update must never replace uncommitted user text.
 */
describe('CommitField', () => {
  it('keeps an uncommitted draft when the model value changes underneath', () => {
    const onCommit = vi.fn();
    const { rerender } = render(
      <CommitField value="" onCommit={onCommit} testId="field" multiline />,
    );
    const input = screen.getByTestId<HTMLTextAreaElement>('field');

    fireEvent.change(input, { target: { value: 'Пакет для вечерней игры.' } });
    expect(input.value).toBe('Пакет для вечерней игры.');

    // R-CREDIT-4: the store refresh from the automatic `package.setCredit` op
    // lands between the keystroke and the commit.
    rerender(<CommitField value={CREDIT_BLOCK_EN} onCommit={onCommit} testId="field" multiline />);

    expect(input.value).toBe('Пакет для вечерней игры.');

    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('Пакет для вечерней игры.');
  });

  it('adopts an external value when the field has no pending draft', () => {
    const onCommit = vi.fn();
    const { rerender } = render(
      <CommitField value="" onCommit={onCommit} testId="field" multiline />,
    );
    const input = screen.getByTestId<HTMLTextAreaElement>('field');

    rerender(<CommitField value={CREDIT_BLOCK_EN} onCommit={onCommit} testId="field" multiline />);
    expect(input.value).toBe(CREDIT_BLOCK_EN);

    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
