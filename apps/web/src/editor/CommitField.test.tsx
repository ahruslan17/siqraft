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

  it('resizes an auto-growing textarea when the draft or the external value changes', () => {
    const onCommit = vi.fn();
    const { rerender } = render(
      <CommitField value="" onCommit={onCommit} testId="field" multiline autoGrow />,
    );
    const input = screen.getByTestId<HTMLTextAreaElement>('field');
    let contentHeight = 60;
    Object.defineProperty(input, 'scrollHeight', {
      configurable: true,
      get: () => contentHeight,
    });
    Object.defineProperty(input, 'clientHeight', {
      configurable: true,
      get: () => Number.parseFloat(input.style.height) || 0,
    });

    contentHeight = 132;
    fireEvent.change(input, { target: { value: 'Длинный вопрос '.repeat(40) } });
    expect(input.style.height).toBe('132px');
    fireEvent.blur(input);

    // X27: an agent edit or an undo adopts a new value without any keystroke.
    contentHeight = 48;
    rerender(
      <CommitField value="Короткий вопрос" onCommit={onCommit} testId="field" multiline autoGrow />,
    );
    expect(input.value).toBe('Короткий вопрос');
    expect(input.style.height).toBe('48px');
  });

  it('keeps Enter as a newline and commits on Ctrl/Cmd+Enter', () => {
    const onCommit = vi.fn();
    render(<CommitField value="" onCommit={onCommit} testId="field" multiline autoGrow />);
    const input = screen.getByTestId<HTMLTextAreaElement>('field');
    const text = 'Первая строка\nВторая строка';

    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(text);

    fireEvent.change(input, { target: { value: `${text}\nТретья` } });
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(onCommit).toHaveBeenLastCalledWith(`${text}\nТретья`);
  });
});
