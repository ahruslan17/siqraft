// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InlineSelect, type InlineSelectOption } from './InlineSelect.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const OPTIONS: readonly InlineSelectOption[] = [
  { value: '', label: 'Обычный' },
  { value: 'secret', label: 'Секрет' },
  { value: 'stake', label: 'Ставка' },
];

function Harness({
  initial = '',
  onChange,
}: {
  readonly initial?: string;
  readonly onChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <InlineSelect
      value={value}
      options={OPTIONS}
      ariaLabel="Тип вопроса"
      testId="question-type"
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe('InlineSelect', () => {
  it('announces the label and the current value on the trigger', () => {
    render(<Harness initial="secret" />);
    const trigger = screen.getByRole('button', { name: 'Тип вопроса: Секрет' });
    expect(trigger.getAttribute('data-testid')).toBe('question-type');
    expect(trigger.textContent).toBe('Секрет');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
  });

  it('opens the menu options and marks the current one with a check', () => {
    render(<Harness initial="secret" />);
    fireEvent.click(screen.getByTestId('question-type'));

    expect(screen.getByRole('menu', { name: 'Тип вопроса' })).toBeTruthy();
    expect(screen.getByTestId('question-type-option-')).toBeTruthy();
    const current = screen.getByTestId('question-type-option-secret');
    const other = screen.getByTestId('question-type-option-stake');
    expect(current.textContent).toBe('Секрет');
    expect(current.querySelector('svg')).not.toBeNull();
    expect(other.querySelector('svg')).toBeNull();
  });

  it('calls onChange when another option is selected and closes the menu', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByTestId('question-type'));
    fireEvent.click(screen.getByTestId('question-type-option-stake'));

    expect(onChange).toHaveBeenCalledWith('stake');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByTestId('question-type').textContent).toBe('Ставка');
  });

  it('does not call onChange when the current option is clicked again', () => {
    const onChange = vi.fn();
    render(<Harness initial="secret" onChange={onChange} />);
    fireEvent.click(screen.getByTestId('question-type'));
    fireEvent.click(screen.getByTestId('question-type-option-secret'));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes the menu on Escape', () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('question-type'));
    expect(screen.getByRole('menu')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('question-type'));
  });
});
