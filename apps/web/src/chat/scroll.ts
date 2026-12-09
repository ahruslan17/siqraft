import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * X17: "sticky bottom" for the chat feed. The pure helpers decide how far the
 * feed is from its end; the hook keeps the feed pinned while the user stays at
 * the bottom and leaves the position alone once they scroll up to read history.
 */
export interface ScrollMetrics {
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

/** How close to the end still counts as "at the bottom". */
export const BOTTOM_THRESHOLD_PX = 80;

export function distanceFromBottom(metrics: ScrollMetrics): number {
  return Math.max(0, metrics.scrollHeight - metrics.clientHeight - metrics.scrollTop);
}

export function isNearBottom(
  metrics: ScrollMetrics,
  threshold: number = BOTTOM_THRESHOLD_PX,
): boolean {
  return distanceFromBottom(metrics) <= threshold;
}

/** The "new messages" button is only useful when not at the bottom and scrollable. */
export function shouldShowJump(
  metrics: ScrollMetrics,
  threshold: number = BOTTOM_THRESHOLD_PX,
): boolean {
  return metrics.scrollHeight > metrics.clientHeight && !isNearBottom(metrics, threshold);
}

export interface StickyScroll {
  /** Ref callback for the scrolling feed element. */
  readonly attach: (element: HTMLDivElement | null) => void;
  /** Whether the "new messages" button is visible. */
  readonly showJump: boolean;
  /** Scrolls to the newest message and re-enables the sticky mode. */
  readonly jumpToBottom: (behavior?: ScrollBehavior) => void;
}

function metricsOf(element: HTMLElement): ScrollMetrics {
  return {
    scrollTop: element.scrollTop,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  };
}

export function useStickyScroll(threshold: number = BOTTOM_THRESHOLD_PX): StickyScroll {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [showJump, setShowJump] = useState(false);
  const sticky = useRef(true);
  /** Target of an in-flight smooth scroll; scroll events along the way are ignored. */
  const smoothTarget = useRef<number | null>(null);

  const attach = useCallback((node: HTMLDivElement | null): void => {
    // Ignore the detach callback: the effect below cleans up on unmount, and
    // keeping the last node avoids a state update during removal.
    if (node !== null) {
      setElement(node);
    }
  }, []);

  const follow = useCallback((): void => {
    if (element === null) {
      return;
    }
    if (sticky.current) {
      element.scrollTop = element.scrollHeight;
      setShowJump(false);
      return;
    }
    setShowJump(shouldShowJump(metricsOf(element), threshold));
  }, [element, threshold]);

  const jumpToBottom = useCallback(
    (behavior: ScrollBehavior = 'smooth'): void => {
      if (element === null) {
        return;
      }
      sticky.current = true;
      setShowJump(false);
      const metrics = metricsOf(element);
      const target = metrics.scrollHeight - metrics.clientHeight;
      if (
        behavior === 'smooth' &&
        !isNearBottom(metrics, threshold) &&
        typeof element.scrollTo === 'function'
      ) {
        smoothTarget.current = target;
        try {
          element.scrollTo({ top: target, behavior: 'smooth' });
          return;
        } catch {
          smoothTarget.current = null;
        }
      }
      smoothTarget.current = null;
      element.scrollTop = element.scrollHeight;
    },
    [element, threshold],
  );

  useEffect(() => {
    if (element === null) {
      return;
    }

    const onScroll = (): void => {
      const metrics = metricsOf(element);
      if (smoothTarget.current !== null) {
        if (!isNearBottom(metrics, threshold)) {
          return;
        }
        smoothTarget.current = null;
      }
      sticky.current = isNearBottom(metrics, threshold);
      setShowJump(shouldShowJump(metrics, threshold));
    };
    // A manual gesture during the smooth scroll takes over immediately.
    const releaseSmooth = (): void => {
      smoothTarget.current = null;
    };

    element.addEventListener('scroll', onScroll, { passive: true });
    element.addEventListener('wheel', releaseSmooth, { passive: true });
    element.addEventListener('touchstart', releaseSmooth, { passive: true });
    element.addEventListener('pointerdown', releaseSmooth, { passive: true });

    // Streaming text mutates text nodes without a scroll or a resize event.
    const mutations =
      typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => follow());
    mutations?.observe(element, { childList: true, characterData: true, subtree: true });

    // Layout growth (a new card, an opened "Thoughts" block, a loaded image).
    const resize =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => follow());
    resize?.observe(element.firstElementChild ?? element);

    // A freshly mounted panel opens on the newest message, like a chat window.
    element.scrollTop = element.scrollHeight;
    setShowJump(false);

    return () => {
      mutations?.disconnect();
      resize?.disconnect();
      element.removeEventListener('scroll', onScroll);
      element.removeEventListener('wheel', releaseSmooth);
      element.removeEventListener('touchstart', releaseSmooth);
      element.removeEventListener('pointerdown', releaseSmooth);
    };
  }, [element, follow, threshold]);

  return { attach, showJump, jumpToBottom };
}
