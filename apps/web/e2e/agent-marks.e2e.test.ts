import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';
import { clickHeaderItem } from './test-utils/header.js';

/**
 * A07: the agent badge in the tree, the "changed by the agent" banner in the
 * question editor and the labelled turn in history. Review shots are only
 * written with `SIQRAFT_SHOTS=1` (X06).
 */
const TURN_LABEL = 'Сделай тему про Прагу на 5 вопросов';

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

interface FiberLike {
  readonly memoizedState?: unknown;
  readonly next?: FiberLike | null;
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
  emit(event: string, params: unknown): void;
}

/** Seeds one labelled agent turn and refreshes the mirrored document. */
async function seedAgentTurn(
  page: Page,
  questionIndices: number | readonly number[],
): Promise<void> {
  const indexes = typeof questionIndices === 'number' ? [questionIndices] : [...questionIndices];
  const result = await page.evaluate(
    ({ indexes: ids, label }: { indexes: readonly number[]; label: string }) => {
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

        let hook = fiber.memoizedState as FiberLike | null | undefined;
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

      const entry = [...(backend?.docs.entries() ?? [])][0];
      const doc = entry?.[1].doc;
      const questions = ids.map((index) => doc?.pkg.rounds[0]?.themes[0]?.questions[index]);
      if (
        backend === null ||
        entry === undefined ||
        doc === undefined ||
        questions.some((question) => question === undefined)
      ) {
        return 'no document';
      }

      const group = doc.beginGroup('agent:claude-code', label);
      for (const question of questions) {
        if (question === undefined) {
          continue;
        }
        doc.apply(
          { op: 'question.setPrice', params: { question: { id: question.id }, price: 450 } },
          { author: 'agent:claude-code', group },
        );
        doc.apply(
          {
            op: 'question.setInfo',
            params: {
              node: { id: question.id },
              comments: 'Агент подготовил вопрос и проверил факты.',
            },
          },
          { author: 'agent:claude-code', group },
        );
      }
      doc.endGroup(group);
      backend.emit('doc.changed', {
        docId: entry[0],
        seq: 0,
        changed: [],
        author: 'agent:claude-code',
      });
      return 'ok';
    },
    { indexes, label: TURN_LABEL },
  );

  expect(result).toBe('ok');
}

async function selectQuestion(page: Page, text: string): Promise<void> {
  await page.locator('[data-kind="question"]').filter({ hasText: text }).click();
  await expect(page.getByTestId('question-editor')).toBeVisible();
}

async function blur(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function screenshot(page: Page, name: string): Promise<void> {
  await blur(page);
  await capture(page, 'A07', name);
}

test('agent tree badge and editor banner, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await seedAgentTurn(page, 4);

  await expect(page.locator('[data-kind="question"]').filter({ hasText: 'агент' })).toHaveCount(1);
  await selectQuestion(page, 'Какой пражский замок');
  await expect(page.getByTestId('question-agent-badge')).toBeVisible();
  await expect(page.getByTestId('agent-notice')).toContainText('изменено агентом, не проверено');
  await expect(page.getByRole('button', { name: 'Отметить проверенным' })).toBeVisible();
  await screenshot(page, '01-tree-badge-and-editor-banner-light.png');

  await page.getByRole('button', { name: 'Отметить проверенным' }).click();
  await expect(page.getByTestId('question-agent-badge')).toHaveCount(0);
  await expect(page.locator('[data-kind="question"]').filter({ hasText: 'агент' })).toHaveCount(0);
  await screenshot(page, '02-verified-light.png');
});

test('verification clears only the current question mark', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await seedAgentTurn(page, [3, 4]);

  await expect(page.locator('[data-kind="question"]').filter({ hasText: 'агент' })).toHaveCount(2);

  await selectQuestion(page, 'Какой пражский замок');
  await expect(page.getByTestId('question-agent-badge')).toBeVisible();
  await page.getByRole('button', { name: 'Отметить проверенным' }).click();
  await expect(page.getByTestId('question-agent-badge')).toHaveCount(0);
  await expect(page.getByTestId('agent-notice')).toHaveCount(0);
  await expect(page.locator('[data-kind="question"]').filter({ hasText: 'агент' })).toHaveCount(1);
  await screenshot(page, '04-per-node-verified-light.png');

  await selectQuestion(page, 'Сколько пролётов');
  await expect(page.getByTestId('question-agent-badge')).toBeVisible();
  await expect(page.getByTestId('agent-notice')).toContainText('изменено агентом, не проверено');

  await seedAgentTurn(page, 4);
  await expect(page.locator('[data-kind="question"]').filter({ hasText: 'агент' })).toHaveCount(2);
  await selectQuestion(page, 'Какой пражский замок');
  await expect(page.getByTestId('question-agent-badge')).toBeVisible();
});

test('mark all as verified clears every tree badge', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await seedAgentTurn(page, [3, 4]);

  await expect(page.locator('[data-kind="question"]').filter({ hasText: 'агент' })).toHaveCount(2);
  const verifyAll = page.getByTestId('agent-verify-all');
  await expect(verifyAll).toBeVisible();
  await expect(verifyAll).toContainText('Отметить все проверенными (2)');

  await page.setViewportSize({ width: 1280, height: 800 });
  const overflow = await verifyAll.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(overflow).toBe(0);
  await expect(page.getByTestId('tree-panel')).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await capture(page, 'X19', 'verify-all.png');

  await verifyAll.click();
  await expect(page.locator('[data-kind="question"]').filter({ hasText: 'агент' })).toHaveCount(0);
  await expect(verifyAll).toHaveCount(0);
});

test('history with a labelled agent turn, light theme', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await seedAgentTurn(page, 4);

  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(page.getByRole('button', { name: 'Развернуть' })).toBeVisible();
  await clickHeaderItem(page, 'history-button');
  await expect(page.getByTestId('history-panel')).toBeVisible();
  await expect(page.getByTestId(/history-group-/u).first()).toContainText(
    `Ход агента «${TURN_LABEL}»`,
  );
  await screenshot(page, '03-history-labelled-turn-light.png');
});
