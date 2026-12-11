import { useLayoutEffect, useRef, useState } from 'react';

import { fitFontSize, MIN_FONT_SIZE } from './fit.js';
import styles from './PreviewOverlay.module.css';

export interface FitTextProps {
  readonly text: string;
  readonly maxFontSize?: number;
  readonly minFontSize?: number;
  /** Replaces the default filling box, for example inside the answer card. */
  readonly className?: string | undefined;
  /** `preview-stage-text` for the question text, etc. */
  readonly testId?: string | undefined;
  /** PV07: reports every overflow change so the warnings panel can react. */
  readonly onOverflow?: ((overflow: boolean) => void) | undefined;
}

/**
 * PV05: text that shrinks to fit its box, mirroring SIGame's `FillManager`.
 * The box never scrolls: the largest fitting whole-pixel size is picked from
 * `maxFontSize` down to `minFontSize`. When even the minimum overflows, the
 * text stays readable and `data-overflow="true"` lets PV07 warn.
 */
export function FitText({
  text,
  maxFontSize = 64,
  minFontSize = MIN_FONT_SIZE,
  className,
  testId,
  onOverflow,
}: FitTextProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState(maxFontSize);
  const [overflow, setOverflow] = useState(false);
  // The callback may be an inline closure; keep the effect independent of it.
  const onOverflowRef = useRef(onOverflow);
  onOverflowRef.current = onOverflow;
  const overflowRef = useRef(false);
  const reportedRef = useRef(false);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const node = textRef.current;
    if (box === null || node === null) {
      return;
    }

    const fit = (): void => {
      if (box.clientWidth <= 0 || box.clientHeight <= 0) {
        return;
      }
      const result = fitFontSize({
        minFontSize,
        maxFontSize,
        availableWidth: box.clientWidth,
        availableHeight: box.clientHeight,
        measure: (fontSize) => {
          node.style.fontSize = `${fontSize}px`;
          const rect = node.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        },
      });
      // The search leaves the node at its last probe; pin it to the winner
      // even when React skips the state update.
      node.style.fontSize = `${result.size}px`;
      setSize(result.size);
      setOverflow(result.overflow);
      // Always report the first measurement, so a stale warning from a
      // previous visit to the same component is cleared by a `false`.
      if (!reportedRef.current || overflowRef.current !== result.overflow) {
        reportedRef.current = true;
        overflowRef.current = result.overflow;
        onOverflowRef.current?.(result.overflow);
      }
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => {
      observer.disconnect();
    };
  }, [text, maxFontSize, minFontSize]);

  return (
    <div
      ref={boxRef}
      className={className ?? styles.fitBox}
      data-testid={testId}
      data-font-size={size}
      data-overflow={overflow ? 'true' : 'false'}
    >
      <div className={styles.fitText}>
        <span ref={textRef} style={{ fontSize: `${size}px` }}>
          {text}
        </span>
      </div>
    </div>
  );
}
