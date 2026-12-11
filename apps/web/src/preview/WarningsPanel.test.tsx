// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Issue } from '@siqraft/core';

import { I18nProvider } from '../i18n/index.js';
import { WarningsPanel } from './WarningsPanel.js';
import type { PreviewWarning } from './warnings.js';

function issue(overrides: Partial<Issue> = {}): Issue {
  return {
    code: 'limits.exceeded',
    severity: 'warning',
    path: 'r1.t1.q1',
    nodeId: 'q1',
    params: { kind: 'item.value', actual: 2000, limit: 1500 },
    ...overrides,
  };
}

function warning(overrides: Partial<PreviewWarning> = {}): PreviewWarning {
  return {
    code: 'noRightAnswer',
    severity: 'warning',
    nodeId: 'q1',
    params: {},
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('WarningsPanel', () => {
  it('shows scene checks and validator findings with a count', () => {
    window.localStorage.setItem('siqraft.lang', 'ru');

    render(
      <I18nProvider>
        <WarningsPanel
          warnings={[
            warning(),
            warning({
              code: 'missingMedia',
              severity: 'error',
              params: { name: 'map.png', category: 'Images' },
            }),
          ]}
          issues={[issue()]}
          onGoToNode={() => undefined}
          onClose={() => undefined}
        />
      </I18nProvider>,
    );

    const panel = screen.getByTestId('preview-warnings-panel');
    expect(panel.getAttribute('data-count')).toBe('3');
    expect(panel.getAttribute('data-errors')).toBe('1');
    expect(screen.getAllByTestId('preview-warning')).toHaveLength(3);
    expect(panel.textContent ?? '').toContain('Правильного ответа нет');
    expect(panel.textContent ?? '').toContain('Файл «map.png» отсутствует');
    expect(panel.textContent ?? '').toContain('Превышен лимит');
  });

  it('opens the warning node in the editor and can be collapsed', async () => {
    window.localStorage.setItem('siqraft.lang', 'ru');
    const onGoToNode = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();

    render(
      <I18nProvider>
        <WarningsPanel
          warnings={[warning()]}
          issues={[]}
          onGoToNode={onGoToNode}
          onClose={onClose}
        />
      </I18nProvider>,
    );

    await user.click(screen.getByTestId('preview-warning-go'));
    expect(onGoToNode).toHaveBeenCalledWith('q1');

    await user.click(screen.getByTestId('preview-warnings-collapse'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says so when the scene has no problems', () => {
    window.localStorage.setItem('siqraft.lang', 'ru');

    render(
      <I18nProvider>
        <WarningsPanel
          warnings={[]}
          issues={[]}
          onGoToNode={() => undefined}
          onClose={() => undefined}
        />
      </I18nProvider>,
    );

    expect(screen.getByTestId('preview-warnings-empty').textContent).toContain(
      'проблем не найдено',
    );
  });
});
