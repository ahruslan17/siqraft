import { useRef, useState } from 'react';

import { Menu, type MenuEntry } from './Menu.js';
import styles from './InlineSelect.module.css';

export interface InlineSelectOption {
  readonly value: string;
  readonly label: string;
}

export interface InlineSelectProps {
  readonly value: string;
  readonly options: readonly InlineSelectOption[];
  readonly onChange: (value: string) => void;
  /** Accessible name; the trigger is announced as "<ariaLabel>: <value>". */
  readonly ariaLabel: string;
  readonly testId?: string | undefined;
}

/**
 * RD06: a text-looking select. The trigger has no border or arrow and opens a
 * Menu popover; the current option carries a check mark.
 */
export function InlineSelect({ value, options, onChange, ariaLabel, testId }: InlineSelectProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const current = options.find((option) => option.value === value) ?? options[0];

  const items: readonly MenuEntry[] = options.map((option) => ({
    id: option.value === '' ? '__empty__' : option.value,
    label: option.label,
    checked: option.value === value,
    testId: testId === undefined ? undefined : `${testId}-option-${option.value}`,
    onSelect: () => {
      if (option.value !== value) {
        onChange(option.value);
      }
    },
  }));

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-label={`${ariaLabel}: ${current?.label ?? ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={testId}
        onClick={() => setOpen((next) => !next)}
      >
        {current?.label ?? ''}
      </button>
      <Menu
        open={open}
        anchorRef={triggerRef}
        items={items}
        ariaLabel={ariaLabel}
        testId={testId === undefined ? undefined : `${testId}-menu`}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
