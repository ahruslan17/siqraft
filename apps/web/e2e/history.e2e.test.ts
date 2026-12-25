import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';
import { clickHeaderItem, openHeaderMenu } from './test-utils/header.js';
import { selectInline } from './test-utils/inline-select.js';

/**
 * D06: undo/redo through hotkeys and the history panel against mockup screen
 * 06. Paths follow the D00 screenshot conventions; the mockup is 1440×900.
 * Review shots are only written with `SIQRAFT_SHOTS=1` (X06).
 */

async function prepare(page: Page, theme: 'light' | 'dark' = 'light'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openDemoPackage(page: Page): Promise<void> {
  await page.getByTestId('open-file').setInputFiles({
    name: 'demo.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(demoPackageBytes()),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.evaluate(() => document.fonts.ready);
}

interface HookLike {
  readonly memoizedState?: unknown;
  readonly next?: HookLike | null;
}

interface FiberLike {
  readonly memoizedState?: HookLike | null;
  readonly child?: FiberLike | null;
  readonly sibling?: FiberLike | null;
}

interface DocLike {
  readonly pkg: {
    readonly rounds: readonly {
      readonly themes: readonly { readonly questions: readonly { readonly id: string }[] }[];
    }[];
  };
  beginGroup(author: string, label: string): string;
  endGroup(group: string): void;
  apply(
    call: { readonly op: string; readonly params: unknown },
    meta: { readonly author: string; readonly group: string },
  ): unknown;
}

interface BackendLike {
  readonly docs: Map<string, { readonly doc: DocLike }>;
}

/**
 * Seeds one agent turn. Web mode has no chat yet (A05) and the in-process
 * backend always records UI calls as `user`, so the black-box e2e reaches the
 * document through the React tree to produce a realistic `agent:<id>` group.
 */
async function seedAgentTurn(page: Page, questionIndex: number): Promise<void> {
  const result = await page.evaluate((index: number) => {
    const root = document.getElementById('root');
    if (root === null) {
      return 'no root';
    }
    const key = Object.keys(root).find((name) => name.startsWith('__reactContainer$'));
    if (key === undefined) {
      return 'no fiber root';
    }

    const seen = new Set<unknown>();
    const stack: unknown[] = [(root as unknown as Record<string, unknown>)[key]];
    let backend: BackendLike | null = null;
    while (stack.length > 0) {
      const fiber = stack.pop() as FiberLike | null;
      if (fiber === null || typeof fiber !== 'object' || seen.has(fiber)) {
        continue;
      }
      seen.add(fiber);

      let hook = fiber.memoizedState;
      for (let guard = 0; hook !== null && hook !== undefined && guard < 50; guard += 1) {
        const value = hook.memoizedState;
        if (
          value !== null &&
          typeof value === 'object' &&
          typeof (value as { readonly 'doc.apply'?: unknown })['doc.apply'] === 'function'
        ) {
          backend = value as BackendLike;
          break;
        }
        hook = hook.next;
      }
      if (backend !== null) {
        break;
      }
      if (fiber.child !== null && fiber.child !== undefined) {
        stack.push(fiber.child);
      }
      if (fiber.sibling !== null && fiber.sibling !== undefined) {
        stack.push(fiber.sibling);
      }
    }

    const doc = [...(backend?.docs.values() ?? [])][0]?.doc;
    const question = doc?.pkg.rounds[0]?.themes[0]?.questions[index];
    if (doc === undefined || question === undefined) {
      return 'no document';
    }

    const group = doc.beginGroup('agent:claude-code', 'demo turn');
    doc.apply(
      { op: 'question.setPrice', params: { question: { id: question.id }, price: 450 } },
      { author: 'agent:claude-code', group },
    );
    doc.apply(
      {
        op: 'question.setInfo',
        params: { node: { id: question.id }, comments: 'Проверено агентом' },
      },
      { author: 'agent:claude-code', group },
    );
    doc.endGroup(group);
    return 'ok';
  }, questionIndex);

  expect(result).toBe('ok');
}

async function selectQuestion(page: Page, text: string): Promise<void> {
  await page.locator('[data-kind="question"]').filter({ hasText: text }).click();
  await expect(page.getByTestId('question-editor')).toBeVisible();
}

async function commitPrice(page: Page, price: number): Promise<void> {
  const field = page.getByTestId('question-price');
  await field.fill(String(price));
  await field.press('Tab');
  await expect(field).toHaveValue(String(price));
}

async function commitComment(page: Page, text: string): Promise<void> {
  const field = page.getByTestId('question-comment');
  await field.fill(text);
  await field.press('Tab');
  await expect(field).toHaveValue(text);
}

async function blur(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function screenshot(page: Page, name: string): Promise<void> {
  await blur(page);
  await capture(page, 'D06', name);
}

/** Three user edits, undo×2 and redo, plus one agent turn, then opens history. */
async function openHistoryWithEdits(page: Page): Promise<void> {
  await openDemoPackage(page);
  await selectQuestion(page, 'Какой пражский замок');

  await commitPrice(page, 400);
  await selectInline(page, 'question-type', 'secret');
  await expect(page.getByTestId('question-type')).toHaveText('Секрет');
  await commitComment(page, 'Вопрос для вечерней игры.');
  await blur(page);

  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('question-price')).toHaveValue('400');
  await expect(page.getByTestId('question-type')).toHaveText('Обычный');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.getByTestId('question-type')).toHaveText('Секрет');

  await seedAgentTurn(page, 4);
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(page.getByRole('button', { name: 'Развернуть' })).toBeVisible();
  await clickHeaderItem(page, 'history-button');
  await expect(page.getByTestId('history-panel')).toBeVisible();
  await expect(page.getByTestId(/history-group-/u).first()).toContainText('Ход агента «demo turn»');
}

test('undo and redo with hotkeys and the history panel, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openHistoryWithEdits(page);
  await screenshot(page, '06-history-light.png');
});

test('history panel, dark theme', async ({ page }) => {
  await prepare(page, 'dark');
  await page.goto('/');
  await openHistoryWithEdits(page);
  await screenshot(page, '06-history-dark.png');
});

test('undo button follows the journal and history selection', async ({ page }) => {
  await prepare(page);
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page, 'На какой реке стоит Прага?');

  await openHeaderMenu(page);
  await expect(page.getByTestId('undo-button')).toBeDisabled();
  await page.keyboard.press('Escape');
  await commitPrice(page, 250);
  await commitComment(page, 'Проверено.');
  await openHeaderMenu(page);
  await expect(page.getByTestId('undo-button')).toBeEnabled();
  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('question-comment')).toHaveValue('');
  await openHeaderMenu(page);
  await expect(page.getByTestId('redo-button')).toBeEnabled();
  await page.keyboard.press('Escape');

  await clickHeaderItem(page, 'history-button');
  const firstGroup = page.getByTestId(/history-group-/u).first();
  await expect(firstGroup).toBeVisible();
  await firstGroup.getByRole('button').first().click();
  await expect(
    page.locator('[data-kind="question"]').filter({ hasText: 'На какой реке' }),
  ).toHaveClass(/Selected|selected/u);
});
