import type { PreviewScene } from '@siqraft/core';

/**
 * One navigable frame of the preview walk. A scene without steps (package,
 * round, table, theme, final) has exactly one frame; question and answer scenes
 * are split into their content steps, so Left/Right move inside a scene before
 * crossing its boundary.
 */
export interface PreviewFrame {
  readonly sceneIndex: number;
  readonly stepIndex: number;
  readonly scene: PreviewScene;
}

export interface PreviewNavigation {
  readonly frames: readonly PreviewFrame[];
  /** Zero-based index of the current frame. */
  readonly index: number;
}

export type PreviewNavigationAction =
  | { readonly type: 'next' }
  | { readonly type: 'prev' }
  | { readonly type: 'reset'; readonly scenes: readonly PreviewScene[] };

export function sceneStepCount(scene: PreviewScene): number {
  if (scene.kind === 'question' || scene.kind === 'answer') {
    return Math.max(scene.steps.length, 1);
  }
  return 1;
}

/** Flattens the scene list into the linear sequence the shell walks. */
export function buildFrames(scenes: readonly PreviewScene[]): readonly PreviewFrame[] {
  const frames: PreviewFrame[] = [];
  for (const [sceneIndex, scene] of scenes.entries()) {
    const steps = sceneStepCount(scene);
    for (let stepIndex = 0; stepIndex < steps; stepIndex += 1) {
      frames.push({ sceneIndex, stepIndex, scene });
    }
  }
  return frames;
}

export function initPreviewNavigation(scenes: readonly PreviewScene[]): PreviewNavigation {
  return { frames: buildFrames(scenes), index: 0 };
}

/**
 * Pure navigation reducer: `next` and `prev` clamp at the ends, `reset` rebuilds
 * the frames when the snapshot changes while the overlay is open.
 */
export function previewNavigationReducer(
  state: PreviewNavigation,
  action: PreviewNavigationAction,
): PreviewNavigation {
  if (action.type === 'reset') {
    return initPreviewNavigation(action.scenes);
  }

  const last = state.frames.length - 1;
  if (last < 0) {
    return state;
  }

  const index =
    action.type === 'next' ? Math.min(state.index + 1, last) : Math.max(state.index - 1, 0);
  return index === state.index ? state : { ...state, index };
}

/** The frame at the current position; `null` when there is nothing to show. */
export function currentFrame(state: PreviewNavigation): PreviewFrame | null {
  return state.frames[state.index] ?? null;
}

/** `n / N` of the whole walk; `0 / 0` for an empty preview. */
export function counterPosition(state: PreviewNavigation): { n: number; total: number } {
  return {
    n: state.frames.length === 0 ? 0 : state.index + 1,
    total: state.frames.length,
  };
}
