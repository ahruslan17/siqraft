import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { createPortal } from 'react-dom';

import { Icon, type IconName } from './Icon.js';
import styles from './Menu.module.css';

const EDGE = 8;
const GAP = 4;

export interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly shortcut?: string | undefined;
  /** Quiet right-aligned secondary text, used by the session list. */
  readonly meta?: string | undefined;
  readonly icon?: IconName | undefined;
  readonly danger?: boolean | undefined;
  readonly checked?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly title?: string | undefined;
  readonly testId?: string | undefined;
  readonly onSelect: () => void;
}

export interface MenuSeparator {
  readonly separator: true;
}

export type MenuEntry = MenuItem | MenuSeparator;

export interface MenuAnchorPoint {
  readonly x: number;
  readonly y: number;
}

interface MenuSharedProps {
  readonly open: boolean;
  readonly items: readonly MenuEntry[];
  readonly onClose: () => void;
  readonly ariaLabel?: string | undefined;
  readonly testId?: string | undefined;
  readonly className?: string | undefined;
}

/** Anchored either to a trigger element or to a viewport point (context menu). */
export type MenuProps = MenuSharedProps &
  (
    | { readonly anchorRef: RefObject<HTMLElement | null>; readonly anchorPoint?: undefined }
    | { readonly anchorPoint: MenuAnchorPoint; readonly anchorRef?: undefined }
  );

function isSeparator(entry: MenuEntry): entry is MenuSeparator {
  return 'separator' in entry;
}

interface Position {
  readonly left: number;
  readonly top: number;
}

/**
 * Popover menu anchored to the button in `anchorRef` or to a viewport point in
 * `anchorPoint` (context menus). The caller owns the open state and anchor
 * attributes (`aria-haspopup`, `aria-expanded`).
 */
export function Menu({
  open,
  anchorRef,
  anchorPoint,
  items,
  onClose,
  ariaLabel,
  testId,
  className,
}: MenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const pointX = anchorPoint?.x;
  const pointY = anchorPoint?.y;

  const place = useCallback((): void => {
    const menu = menuRef.current;
    if (menu === null) {
      return;
    }
    const anchor = anchorRef?.current ?? null;
    if (anchor === null && pointX === undefined) {
      return;
    }
    const width = menu.offsetWidth || menu.getBoundingClientRect().width;
    const height = menu.offsetHeight || menu.getBoundingClientRect().height;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let left: number;
    let top: number;
    if (pointX !== undefined && pointY !== undefined) {
      left = pointX;
      top = pointY;
    } else if (anchor !== null) {
      const rect = anchor.getBoundingClientRect();
      left = rect.left;
      if (left + width > viewportWidth - EDGE) {
        left = rect.right - width;
      }
      top = rect.bottom + GAP;
      if (top + height > viewportHeight - EDGE) {
        const above = rect.top - GAP - height;
        top = above >= EDGE ? above : viewportHeight - height - EDGE;
      }
    } else {
      return;
    }
    left = Math.max(EDGE, Math.min(left, viewportWidth - width - EDGE));
    top = Math.max(EDGE, Math.min(top, viewportHeight - height - EDGE));
    setPosition({ left, top });
  }, [anchorRef, pointX, pointY]);

  useLayoutEffect(() => {
    if (open) {
      place();
    }
  }, [open, place, items]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const menu = menuRef.current;
    if (menu === null) {
      return;
    }
    const first = menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    (first ?? menu).focus();
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onMouseDown = (event: MouseEvent): void => {
      const target = event.target as Node | null;
      if (target === null) {
        return;
      }
      if (menuRef.current?.contains(target) === true) {
        return;
      }
      if (anchorRef?.current?.contains(target) === true) {
        return;
      }
      onClose();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onClose();
      anchorRef?.current?.focus();
    };
    const onResize = (): void => place();
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [open, onClose, anchorRef, place]);

  if (!open) {
    return null;
  }

  const select = (item: MenuItem): void => {
    if (item.disabled === true) {
      return;
    }
    onClose();
    item.onSelect();
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const menu = menuRef.current;
    if (menu === null) {
      return;
    }
    const buttons = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    );
    if (buttons.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next =
        current === -1
          ? delta === 1
            ? 0
            : buttons.length - 1
          : (current + delta + buttons.length) % buttons.length;
      buttons[next]?.focus();
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : buttons.length - 1;
      buttons[next]?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const target =
        event.target instanceof HTMLElement
          ? event.target.closest<HTMLButtonElement>('[role="menuitem"]')
          : null;
      if (target === null || target.disabled) {
        return;
      }
      event.preventDefault();
      target.click();
    }
  };

  const content = (
    <div
      ref={menuRef}
      className={className === undefined ? styles.menu : `${styles.menu} ${className}`}
      role="menu"
      aria-label={ariaLabel}
      aria-orientation="vertical"
      tabIndex={-1}
      data-testid={testId}
      style={
        position === null
          ? { visibility: 'hidden' }
          : { left: `${String(position.left)}px`, top: `${String(position.top)}px` }
      }
      onKeyDown={onMenuKeyDown}
    >
      {items.map((entry, index) =>
        isSeparator(entry) ? (
          <div key={`separator-${String(index)}`} className={styles.separator} role="separator" />
        ) : (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            className={entry.danger === true ? `${styles.item} ${styles.danger}` : styles.item}
            disabled={entry.disabled === true}
            title={entry.title}
            data-testid={entry.testId}
            onClick={() => select(entry)}
          >
            {entry.icon === undefined ? null : (
              <Icon name={entry.icon} size={14} className={styles.icon ?? ''} />
            )}
            <span className={styles.label}>{entry.label}</span>
            {entry.checked === true ? (
              <span className={styles.check} aria-hidden="true">
                <Icon name="check" size={14} />
              </span>
            ) : null}
            {entry.shortcut === undefined ? null : (
              <span className={styles.shortcut}>{entry.shortcut}</span>
            )}
            {entry.meta === undefined ? null : <span className={styles.meta}>{entry.meta}</span>}
          </button>
        ),
      )}
    </div>
  );

  return createPortal(content, document.body);
}
