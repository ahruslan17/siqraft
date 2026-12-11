import { describe, expect, it } from 'vitest';

import type { PreviewScene } from '@siqraft/core';

import {
  buildFrames,
  counterPosition,
  currentFrame,
  initPreviewNavigation,
  previewNavigationReducer,
  questionFrameIndex,
  sceneStepCount,
} from './navigation.js';

function packageScene(): PreviewScene {
  return { kind: 'package', name: 'Pack', logo: 'logo.png', comments: 'Made with Siqraft' };
}

function tableScene(): PreviewScene {
  return { kind: 'table', roundIndex: 0, played: new Set(['q1']) };
}

function questionScene(steps: number): PreviewScene {
  return {
    kind: 'question',
    roundIndex: 0,
    themeIndex: 0,
    questionIndex: 0,
    steps: Array.from({ length: steps }, () => ({ kind: 'ask' as const })),
  };
}

describe('buildFrames', () => {
  it('gives a single frame to scenes without steps', () => {
    const frames = buildFrames([packageScene(), tableScene()]);
    expect(frames).toHaveLength(2);
    expect(frames.map((frame) => frame.stepIndex)).toEqual([0, 0]);
    expect(frames.map((frame) => frame.scene.kind)).toEqual(['package', 'table']);
  });

  it('splits question and answer scenes into their steps', () => {
    const scenes = [packageScene(), questionScene(3), tableScene()];
    const frames = buildFrames(scenes);
    expect(frames).toHaveLength(5);
    expect(frames.map((frame) => `${frame.sceneIndex}:${frame.stepIndex}`)).toEqual([
      '0:0',
      '1:0',
      '1:1',
      '1:2',
      '2:0',
    ]);
  });

  it('still yields one frame for a scene with no steps', () => {
    expect(sceneStepCount(questionScene(0))).toBe(1);
    expect(buildFrames([questionScene(0)])).toHaveLength(1);
  });

  it('returns an empty sequence for an empty preview', () => {
    expect(buildFrames([])).toEqual([]);
  });
});

describe('previewNavigationReducer', () => {
  const scenes = [packageScene(), questionScene(2), tableScene()];

  it('moves forward and backward through scene and step boundaries', () => {
    let state = initPreviewNavigation(scenes);

    state = previewNavigationReducer(state, { type: 'next' });
    expect(currentFrame(state)).toMatchObject({ sceneIndex: 1, stepIndex: 0 });

    state = previewNavigationReducer(state, { type: 'next' });
    expect(currentFrame(state)).toMatchObject({ sceneIndex: 1, stepIndex: 1 });

    state = previewNavigationReducer(state, { type: 'next' });
    expect(currentFrame(state)).toMatchObject({ sceneIndex: 2, stepIndex: 0 });

    state = previewNavigationReducer(state, { type: 'prev' });
    expect(currentFrame(state)).toMatchObject({ sceneIndex: 1, stepIndex: 1 });

    state = previewNavigationReducer(state, { type: 'prev' });
    expect(currentFrame(state)).toMatchObject({ sceneIndex: 1, stepIndex: 0 });

    state = previewNavigationReducer(state, { type: 'prev' });
    expect(currentFrame(state)).toMatchObject({ sceneIndex: 0, stepIndex: 0 });
  });

  it('clamps at the first and last frame', () => {
    const first = initPreviewNavigation(scenes);
    expect(previewNavigationReducer(first, { type: 'prev' })).toBe(first);

    let last = first;
    for (let i = 0; i < 10; i += 1) {
      last = previewNavigationReducer(last, { type: 'next' });
    }
    expect(currentFrame(last)).toMatchObject({ sceneIndex: 2, stepIndex: 0 });
    expect(previewNavigationReducer(last, { type: 'next' })).toBe(last);
  });

  it('jumps to the first frame of a question opened from the board', () => {
    const scenes = [packageScene(), tableScene(), questionScene(2), tableScene()];
    let state = initPreviewNavigation(scenes);

    state = previewNavigationReducer(state, {
      type: 'gotoQuestion',
      roundIndex: 0,
      themeIndex: 0,
      questionIndex: 0,
    });

    expect(currentFrame(state)).toMatchObject({
      sceneIndex: 2,
      stepIndex: 0,
      scene: {
        kind: 'question',
        roundIndex: 0,
        themeIndex: 0,
        questionIndex: 0,
      },
    });
  });

  it('ignores a jump to a question the walk does not contain', () => {
    const state = initPreviewNavigation([packageScene(), tableScene()]);
    const next = previewNavigationReducer(state, {
      type: 'gotoQuestion',
      roundIndex: 0,
      themeIndex: 4,
      questionIndex: 2,
    });
    expect(next).toBe(state);
  });

  it('finds no frame for an absent question', () => {
    const frames = buildFrames([packageScene(), tableScene()]);
    expect(
      questionFrameIndex(frames, { roundIndex: 0, themeIndex: 0, questionIndex: 0 }),
    ).toBeNull();
  });

  it('keeps an empty preview stable', () => {
    const empty = initPreviewNavigation([]);
    expect(previewNavigationReducer(empty, { type: 'next' })).toBe(empty);
    expect(previewNavigationReducer(empty, { type: 'prev' })).toBe(empty);
    expect(currentFrame(empty)).toBeNull();
    expect(counterPosition(empty)).toEqual({ n: 0, total: 0 });
  });

  it('resets to the first frame for a new scene list', () => {
    let state = initPreviewNavigation(scenes);
    state = previewNavigationReducer(state, { type: 'next' });
    state = previewNavigationReducer(state, { type: 'reset', scenes: [tableScene()] });
    expect(state.frames).toHaveLength(1);
    expect(currentFrame(state)).toMatchObject({
      sceneIndex: 0,
      stepIndex: 0,
      scene: { kind: 'table' },
    });
  });
});

describe('counterPosition', () => {
  it('counts from one over the whole walk', () => {
    const state = initPreviewNavigation([packageScene(), questionScene(2)]);
    expect(counterPosition(state)).toEqual({ n: 1, total: 3 });
    const next = previewNavigationReducer(state, { type: 'next' });
    expect(counterPosition(next)).toEqual({ n: 2, total: 3 });
  });
});
