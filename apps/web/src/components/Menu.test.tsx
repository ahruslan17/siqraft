// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Menu, type MenuEntry } from './Menu.js';

afterEach(() => {
  cleanup();
});

function Harness({
  items,
  onSelect,
}: {
  readonly items?: readonly MenuEntry[];
  readonly onSelect?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const entries: readonly MenuEntry[] =
    items ??
    [
      {
        id: 'save',
        label: 'Сохранить',
        shortcut: 'Ctrl+S',
        icon: 'save',
        testId: 'menu-save',
        onSelect: () => onSelect?.('save'),
      },
      { separator: true },
      {
        id: 'delete',
        label: 'Удалить',
        danger: true,
        disabled: true,
        testId: 'menu-delete',
        onSelect: () => onSelect?.('delete'),
      },
      {
        id: 'history',
        label: 'История',
        shortcut: 'Ctrl+H',
        testId: 'menu-history',
        onSelect: () => onSelect?.('history'),
      },
    ];

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        Меню
      </button>
      <Menu
        open={open}
        anchorRef={anchorRef}
        items={entries}
        ariaLabel="Действия"
        onClose={() => setOpen(false)}
      />
    </>
  );
}

function openMenu(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Меню' }));
}

describe('Menu', () => {
  it('opens anchored to the trigger button and renders items and separators', () => {
    render(<Harness />);
    expect(screen.queryByRole('menu')).toBeNull();

    openMenu();

    expect(screen.getByRole('menu', { name: 'Действия' })).toBeTruthy();
    expect(screen.getByTestId('menu-save').textContent).toContain('Сохранить');
    expect(screen.getByTestId('menu-save').textContent).toContain('Ctrl+S');
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
    expect(screen.getAllByRole('separator')).toHaveLength(1);
  });

  it('moves focus with the arrow keys and skips disabled items', () => {
    render(<Harness />);
    openMenu();

    const save = screen.getByTestId('menu-save');
    const history = screen.getByTestId('menu-history');
    expect(document.activeElement).toBe(save);

    fireEvent.keyDown(save, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(history);

    fireEvent.keyDown(history, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(save);

    fireEvent.keyDown(save, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(history);
  });

  it('selects the focused item with Enter', () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    openMenu();

    fireEvent.keyDown(screen.getByTestId('menu-save'), { key: 'Enter' });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('save');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on Escape and returns focus to the anchor', () => {
    render(<Harness />);
    openMenu();
    expect(document.activeElement).toBe(screen.getByTestId('menu-save'));

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Меню' }));
  });

  it('does not select a disabled item', () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    openMenu();

    const disabled = screen.getByTestId('menu-delete');
    fireEvent.click(disabled);
    fireEvent.keyDown(disabled, { key: 'Enter' });

    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('closes when clicking outside the menu', () => {
    render(<Harness />);
    openMenu();

    fireEvent.mouseDown(document.body);

    expect(screen.queryByRole('menu')).toBeNull();
  });
});
