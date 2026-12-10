import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

/** A single idle interval after which an edited field is committed. */
const IDLE_MS = 500;

export interface CommitFieldProps {
  readonly value: string;
  readonly onCommit: (value: string) => void;
  readonly className?: string | undefined;
  readonly inputClassName?: string | undefined;
  readonly id?: string | undefined;
  readonly ariaLabel?: string | undefined;
  readonly testId?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly multiline?: boolean | undefined;
  readonly rows?: number | undefined;
  readonly type?: 'text' | 'number' | undefined;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly autoFocus?: boolean | undefined;
}

/**
 * Local draft input that sends one operation per commit: on blur, on Ctrl/Cmd+
 * Enter, or after 500 ms of idle typing. Keystrokes never produce operations.
 */
export function CommitField({
  value,
  onCommit,
  className,
  inputClassName,
  id,
  ariaLabel,
  testId,
  placeholder,
  multiline = false,
  rows = 2,
  type = 'text',
  min,
  max,
  autoFocus = false,
}: CommitFieldProps) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);
  const committed = useRef(value);

  useEffect(() => {
    // CIFIX-0.2.4: the first edit of an opened package adds the credit block,
    // so a `doc.changed` refresh can deliver a new value between the user's
    // keystroke and the commit. Adopting it would discard the uncommitted
    // draft, so user text wins until it is committed.
    if (latest.current !== committed.current) {
      return;
    }
    setDraft(value);
    latest.current = value;
    committed.current = value;
  }, [value]);

  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
    },
    [],
  );

  const clearTimer = (): void => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const commit = (next: string): void => {
    clearTimer();
    if (next === committed.current) {
      return;
    }
    committed.current = next;
    onCommit(next);
  };

  const schedule = (): void => {
    clearTimer();
    timer.current = setTimeout(() => {
      commit(latest.current);
    }, IDLE_MS);
  };

  const change = (next: string): void => {
    setDraft(next);
    latest.current = next;
    schedule();
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      commit(draft);
    }
  };

  const shared = {
    value: draft,
    id,
    'aria-label': ariaLabel,
    'data-testid': testId,
    placeholder,
    onBlur: () => commit(draft),
    onKeyDown: keyDown,
  };

  if (multiline) {
    return (
      <textarea
        {...shared}
        className={inputClassName ?? className}
        rows={rows}
        onChange={(event) => change(event.target.value)}
      />
    );
  }

  return (
    <input
      {...shared}
      className={inputClassName ?? className}
      type={type}
      min={min}
      max={max}
      onChange={(event) => change(event.target.value)}
      autoFocus={autoFocus}
    />
  );
}
