// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { TreeNode } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { I18nProvider } from '../i18n/index.js';
import { TreePanel } from './TreePanel.js';

const EMPTY_INFO = { authors: [], sources: [], comments: '', showmanComments: '' };

function question(index: number): {
  model: Record<string, unknown>;
  node: TreeNode;
} {
  const id = `q${index}`;
  const title = `Вопрос ${index}`;
  return {
    model: {
      id,
      price: index * 100,
      type: '',
      info: EMPTY_INFO,
      script: null,
      params: [
        {
          name: 'question',
          isRef: false,
          kind: 'content',
          items: [
            {
              type: 'text',
              value: title,
              isRef: false,
              placement: 'screen',
              durationMs: 0,
              waitForFinish: true,
            },
          ],
        },
      ],
      right: ['Ответ'],
      wrong: [],
    },
    node: {
      id,
      path: `r1.t1.${id}`,
      kind: 'question',
      title,
      price: index * 100,
      flags: [],
      children: [],
    },
  };
}

function largeFixture(count: number): { pkg: PackageJson; tree: TreeNode } {
  const items = Array.from({ length: count }, (_, index) => question(index));
  const pkg = {
    id: 'n1',
    name: 'Perf',
    version: 5,
    packageId: 'perf',
    restriction: '',
    date: '',
    publisher: '',
    contactUri: '',
    difficulty: 5,
    logo: '',
    language: 'ru',
    tags: [],
    global: { authors: [], sources: [] },
    info: EMPTY_INFO,
    rounds: [
      {
        id: 'n2',
        type: 'standart',
        name: 'Раунд 1',
        info: EMPTY_INFO,
        themes: [
          {
            id: 'n3',
            name: 'Тема 1',
            info: EMPTY_INFO,
            questions: items.map((item) => item.model),
          },
        ],
      },
    ],
    quality: true,
    media: { Images: [], Audio: [], Video: [], Html: [] },
  } as unknown as PackageJson;

  const tree: TreeNode = {
    id: 'n1',
    path: '',
    kind: 'package',
    title: 'Perf',
    flags: [],
    children: [
      {
        id: 'n2',
        path: 'r1',
        kind: 'round',
        title: 'Раунд 1',
        type: 'standart',
        flags: [],
        children: [
          {
            id: 'n3',
            path: 'r1.t1',
            kind: 'theme',
            title: 'Тема 1',
            flags: [],
            children: items.map((item) => item.node),
          },
        ],
      },
    ],
  };

  return { pkg, tree };
}

afterEach(() => {
  window.localStorage.clear();
});

describe('tree rendering performance', () => {
  // jsdom is much slower than a real browser and varies with machine load; the
  // 200 ms target is a browser budget. This guard only catches accidental
  // quadratic rendering without failing CI on a slow runner.
  it('renders 1000 questions without virtualization', () => {
    window.localStorage.setItem('siqraft.lang', 'ru');
    const { pkg, tree } = largeFixture(1000);
    const started = performance.now();
    render(
      <I18nProvider>
        <TreePanel
          pkg={pkg}
          tree={tree}
          selectedId={null}
          issues={[]}
          agentChangedIds={new Set<string>()}
          onSelect={() => undefined}
          onApply={() => Promise.reject(new Error('not used'))}
          onSearch={() => Promise.resolve([])}
          onVerifyAll={() => undefined}
        />
      </I18nProvider>,
    );
    const elapsed = performance.now() - started;
    expect(document.querySelectorAll('[data-kind="question"]')).toHaveLength(1000);
    expect(elapsed).toBeLessThan(2000);
  });
});
