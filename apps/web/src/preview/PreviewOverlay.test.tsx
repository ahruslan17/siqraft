// @vitest-environment jsdom
import {
  createEmptyPackage,
  createIdGenerator,
  emptyInfo,
  type Package,
  type Param,
  type Question,
} from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toPackageJson } from '../backend/package-json.js';
import type { UiBackend } from '../backend/types.js';
import { I18nProvider } from '../i18n/index.js';
import { PreviewOverlay } from './PreviewOverlay.js';

function textItem(value: string) {
  return {
    type: 'text' as const,
    value,
    isRef: false,
    placement: 'screen' as const,
    durationMs: 0,
    waitForFinish: true,
  };
}

function answerPackage(params: readonly Param[]): PackageJson {
  const base = createEmptyPackage(createIdGenerator(), 'Empty answer');
  const question: Question = {
    id: 'q1',
    price: 100,
    type: '',
    info: emptyInfo(),
    script: null,
    params,
    right: ['Right'],
    wrong: [],
  };
  const pkg: Package = {
    ...base,
    rounds: [
      {
        id: 'r1',
        name: 'Round',
        type: 'standart',
        info: emptyInfo(),
        themes: [{ id: 't1', name: 'Theme', info: emptyInfo(), questions: [question] }],
      },
    ],
  };
  return toPackageJson(pkg);
}

const QUESTION_PARAM: Param = {
  name: 'question',
  isRef: false,
  kind: 'content',
  items: [textItem('Question')],
};

function backend(): UiBackend {
  return {
    kind: 'inprocess',
    'media.get': vi.fn(),
    on: () => () => undefined,
    dispose: () => undefined,
  } as unknown as UiBackend;
}

function renderAnswer(pkg: PackageJson): void {
  window.localStorage.setItem('siqraft.lang', 'ru');
  render(
    <I18nProvider>
      <PreviewOverlay
        pkg={pkg}
        backend={backend()}
        docId="doc-1"
        issues={[]}
        startNodeId="q1"
        onGoToNode={() => undefined}
        onClose={() => undefined}
      />
    </I18nProvider>,
  );
  // theme -> question content -> ask -> answer.
  for (let step = 0; step < 3; step += 1) {
    fireEvent.keyDown(window, { key: 'ArrowRight' });
  }
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PreviewOverlay answer screen', () => {
  it('shows a note instead of the answer when the `answer` content param is empty', () => {
    renderAnswer(
      answerPackage([QUESTION_PARAM, { name: 'answer', isRef: false, kind: 'content', items: [] }]),
    );

    expect(screen.getByTestId('preview-answer-empty-content').textContent).toBe(
      'В игре правильный ответ не будет показан: параметр «answer» пуст.',
    );
    expect(screen.queryByTestId('preview-answer-text')).toBeNull();
  });

  it('keeps the right-answer fallback when the `answer` param is missing', () => {
    renderAnswer(answerPackage([QUESTION_PARAM]));

    expect(screen.queryByTestId('preview-answer-empty-content')).toBeNull();
    expect(screen.getByTestId('preview-answer-text').textContent).toBe('Right');
  });
});
