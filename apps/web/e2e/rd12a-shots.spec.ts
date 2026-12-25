import { expect, test, type Page } from '@playwright/test';
import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  writePackage,
  type CreatedRef,
} from '@siqraft/core';

import { demoPackageBytes, demoPackageWithIssuesBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { clickHeaderItem } from './test-utils/header.js';
import { selectInline } from './test-utils/inline-select.js';

/**
 * RD12a acceptance shots: the validation panel with errors and warnings (light
 * and dark), the clean validation state, and history with several groups and
 * one expanded agent turn (light).
 */

function createdId(ref: CreatedRef | undefined): string {
  if (ref === undefined || !('id' in ref)) {
    throw new Error('Expected a created node');
  }
  return ref.id;
}

function cleanPackageBytes(): Uint8Array {
  const nextId = createIdGenerator();
  const doc = new Doc(createEmptyPackage(nextId, 'Чистый пакет'), coreRegistry, {
    newId: nextId,
  });
  const meta = { author: 'user' as const };
  const round = createdId(
    doc.apply({ op: 'round.add', params: { name: 'Раунд 1' } }, meta).created,
  );
  const theme = createdId(
    doc.apply({ op: 'theme.add', params: { round: { id: round }, name: 'Чехия' } }, meta).created,
  );
  doc.apply(
    {
      op: 'question.add',
      params: {
        theme: { id: theme },
        price: 100,
        text: 'Столица Чехии?',
        answers: ['Прага'],
      },
    },
    meta,
  );
  return writePackage(doc.pkg);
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

async function seedAgentTurn(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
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
    const question = doc?.pkg.rounds[0]?.themes[0]?.questions[0];
    if (doc === undefined || question === undefined) {
      return 'no document';
    }

    const group = doc.beginGroup('agent:claude-code', 'Проверить вопросы о Праге');
    doc.apply(
      { op: 'question.setPrice', params: { question: { id: question.id }, price: 400 } },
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
  });
  expect(result).toBe('ok');
}

async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((mode: string) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openPackage(page: Page, bytes: Uint8Array): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name: 'rd12a.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(bytes),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(page.getByRole('button', { name: 'Развернуть' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => document.fonts.ready);
  await writeShot(page, artifactDir('RD12a'), name);
}

for (const theme of ['light', 'dark'] as const) {
  test(`RD12a validation with issues, ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await openPackage(page, demoPackageWithIssuesBytes());
    await page.getByRole('button', { name: 'Проверить', exact: true }).click();
    const panel = page.getByTestId('validation-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Ошибки');
    await expect(panel).toContainText('Предупреждения');
    await screenshot(page, `validation-issues-${theme}.png`);
  });
}

test('RD12a validation clean, light', async ({ page }) => {
  await prepare(page, 'light');
  await openPackage(page, cleanPackageBytes());
  await page.getByRole('button', { name: 'Проверить', exact: true }).click();
  const panel = page.getByTestId('validation-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Проблем нет');
  await screenshot(page, 'validation-clean.png');
});

test('RD12a history with several groups and one expanded, light', async ({ page }) => {
  await prepare(page, 'light');
  await openPackage(page, demoPackageBytes());
  await page.locator('[data-kind="question"]').filter({ hasText: 'На какой реке' }).click();
  await expect(page.getByTestId('question-editor')).toBeVisible();

  const price = page.getByTestId('question-price');
  await price.fill('300');
  await price.press('Tab');
  await expect(price).toHaveValue('300');
  await selectInline(page, 'question-type', 'secret');
  await expect(page.getByTestId('question-type')).toHaveText('Секрет');
  const comment = page.getByTestId('question-comment');
  await comment.fill('Вопрос для вечерней игры.');
  await comment.press('Tab');
  await expect(comment).toHaveValue('Вопрос для вечерней игры.');

  await seedAgentTurn(page);
  await clickHeaderItem(page, 'history-button');
  const panel = page.getByTestId('history-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId(/history-group-/u)).toHaveCount(4);
  await expect(panel).toContainText('Изменены свойства вопроса');
  await screenshot(page, 'history-expanded-light.png');
  await writeShot(page, artifactDir('RDP2'), 'history-light.png');
});
