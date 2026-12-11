import { expect, test, type Page } from '@playwright/test';

import {
  boardPackageBytes,
  holeyBoardPackageBytes,
  previewPackageBytes,
} from './preview-screens-fixture.js';
import { capture } from './test-utils/artifacts.js';

/**
 * PV04: the real game-like screens (package, round, board, theme, final) over
 * the PV03 shell. The package fixture carries a logo, authors and the credit
 * block, so these specs also cover `media.get` for the logo and the board
 * scale from one to ten themes and prices.
 */

async function prepare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('siqraft.theme', 'light');
    window.localStorage.setItem('siqraft.lang', 'ru');
  });
}

async function openPackage(page: Page, bytes: Uint8Array, name: string): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name,
    mimeType: 'application/x-siq',
    buffer: Buffer.from(bytes),
  });
  await expect(page.getByTestId('tree-package')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function previewFromStart(page: Page): Promise<void> {
  await page.getByTestId('tree-package').click();
  await page.getByTestId('preview-button').click();
  await expect(page.getByTestId('preview-overlay')).toBeVisible();
}

async function advanceTo(page: Page, kind: string, limit = 80): Promise<void> {
  const scene = page.getByTestId('preview-scene');
  for (let step = 0; step < limit; step += 1) {
    if ((await scene.getAttribute('data-kind')) === kind) {
      return;
    }
    await page.keyboard.press('ArrowRight');
  }
  await expect(scene).toHaveAttribute('data-kind', kind);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await capture(page, 'PV04', name);
}

interface BoardMetrics {
  readonly viewportW: number;
  readonly viewportH: number;
  readonly right: number;
  readonly bottom: number;
  readonly scrollW: number;
  readonly clientW: number;
  readonly innerScrollH: number;
  readonly innerClientH: number;
}

async function boardMetrics(page: Page): Promise<BoardMetrics> {
  return page.evaluate(() => {
    const table = document.querySelector<HTMLElement>('[data-testid="preview-table"]');
    const inner = document.querySelector<HTMLElement>('[data-testid="preview-inner"]');
    if (table === null || inner === null) {
      throw new Error('Board is not mounted');
    }
    const rect = table.getBoundingClientRect();
    return {
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      right: rect.right,
      bottom: rect.bottom,
      scrollW: table.scrollWidth,
      clientW: table.clientWidth,
      innerScrollH: inner.scrollHeight,
      innerClientH: inner.clientHeight,
    };
  });
}

function expectFits(metrics: BoardMetrics): void {
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportW + 1);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportH + 1);
  expect(metrics.scrollW).toBeLessThanOrEqual(metrics.clientW + 1);
  expect(metrics.innerScrollH).toBeLessThanOrEqual(metrics.innerClientH + 1);
}

test('package screen renders the logo, authors and credit block', async ({ page }) => {
  await prepare(page);
  await openPackage(page, previewPackageBytes(), 'preview-package.siq');
  await previewFromStart(page);

  const scene = page.getByTestId('preview-scene');
  await expect(scene).toHaveAttribute('data-kind', 'package');
  await expect(page.getByTestId('preview-package-card')).toContainText('Города России');
  await expect(page.getByTestId('preview-package-card')).toContainText('Иван Петров');

  const logo = page.getByTestId('preview-logo');
  await expect(logo).toBeVisible();
  await expect(logo).toHaveJSProperty('complete', true);
  await expect
    .poll(() => logo.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);

  await expect(page.getByTestId('preview-comments')).toContainText('Siqraft');
  await screenshot(page, '01-package.png');
});

test('board cells jump to their question and played cells stay empty', async ({ page }) => {
  await prepare(page);
  await openPackage(page, previewPackageBytes(), 'preview-board.siq');

  // Round splash from the package start.
  await previewFromStart(page);
  await advanceTo(page, 'round');
  await expect(page.getByTestId('preview-scene')).toContainText('Разминка');
  await screenshot(page, '02-round.png');

  // Round table.
  await advanceTo(page, 'table');
  await expect(page.getByTestId('preview-theme-cell-0')).toContainText('История');
  await expect(page.locator('[data-testid^="preview-cell-0-"]')).toHaveCount(5);

  // A click on a cell opens exactly that question.
  await page.getByTestId('preview-cell-1-2').click();
  const scene = page.getByTestId('preview-scene');
  await expect(scene).toHaveAttribute('data-kind', 'question');
  await expect(scene).toHaveAttribute('data-round-index', '0');
  await expect(scene).toHaveAttribute('data-theme-index', '1');
  await expect(scene).toHaveAttribute('data-question-index', '2');
  await expect(page.getByTestId('preview-caption')).toContainText('География');
  await expect(page.getByTestId('preview-caption')).toContainText('300');

  // Esc returns to the editor from wherever the jump landed.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('preview-overlay')).toBeHidden();
});

test('a mid-round board shows already played cells as empty', async ({ page }) => {
  await prepare(page);
  await openPackage(page, previewPackageBytes(), 'preview-mid.siq');

  await page.getByTestId('tree-question-r1.t3.q3').click();
  await page.getByTestId('preview-button').click();
  await expect(page.getByTestId('preview-overlay')).toBeVisible();

  await advanceTo(page, 'table');
  const played = page.locator('[data-testid^="preview-cell-"][data-played="true"]');
  await expect(played.first()).toBeVisible();
  const playedCount = await played.count();
  expect(playedCount).toBeGreaterThan(0);

  for (let index = 0; index < playedCount; index += 1) {
    await expect(played.nth(index)).toHaveText('');
    await expect(played.nth(index)).toBeDisabled();
  }
  await expect(
    page.locator('[data-testid^="preview-cell-"][data-played="false"]').first(),
  ).toBeVisible();
  await screenshot(page, '03-table-mid-round.png');
});

test('a price of -1 is an empty, non-clickable cell', async ({ page }) => {
  await prepare(page);
  await openPackage(page, holeyBoardPackageBytes(), 'preview-hole.siq');
  await previewFromStart(page);
  await advanceTo(page, 'table');

  const hole = page.getByTestId('preview-cell-0-1');
  await expect(hole).toHaveAttribute('data-price', '-1');
  await expect(hole).toHaveText('');
  await expect(hole).toBeDisabled();

  // The hole does not block the other cells or shift their question index.
  await page.getByTestId('preview-cell-0-2').click();
  await expect(page.getByTestId('preview-scene')).toHaveAttribute('data-kind', 'question');
  await expect(page.getByTestId('preview-scene')).toHaveAttribute('data-question-index', '2');
});

test('eight themes by seven prices fit the 1440 board and are captured', async ({ page }) => {
  await prepare(page);
  await openPackage(page, boardPackageBytes(8, 7), 'preview-8x7.siq');
  await previewFromStart(page);
  await advanceTo(page, 'table');

  await expect(page.locator('[data-testid^="preview-theme-cell-"]')).toHaveCount(8);
  await expect(page.locator('[data-testid^="preview-cell-"]')).toHaveCount(56);
  expectFits(await boardMetrics(page));
  await screenshot(page, '04-table-8x7.png');
});

test('one to ten themes and prices fit at 1440x900 and 1280x720', async ({ page }) => {
  const sizes = [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ];
  const boards = [
    { themes: 1, prices: 1 },
    { themes: 10, prices: 10 },
  ];

  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const board of boards) {
      await prepare(page);
      await openPackage(page, boardPackageBytes(board.themes, board.prices), 'preview-scale.siq');
      await previewFromStart(page);
      await advanceTo(page, 'table');

      await expect(page.locator('[data-testid^="preview-theme-cell-"]')).toHaveCount(board.themes);
      await expect(page.locator('[data-testid^="preview-cell-"]')).toHaveCount(
        board.themes * board.prices,
      );
      expectFits(await boardMetrics(page));
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('preview-overlay')).toBeHidden();
    }
  }
});

test('theme announcement and final theme list match the mockup layout', async ({ page }) => {
  await prepare(page);
  await openPackage(page, previewPackageBytes(), 'preview-theme-final.siq');

  await previewFromStart(page);
  await advanceTo(page, 'theme');
  await expect(page.getByTestId('preview-theme-screen')).toBeVisible();
  await expect(page.getByTestId('preview-theme-screen')).toContainText('История');
  await screenshot(page, '05-theme.png');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('preview-overlay')).toBeHidden();

  // Start at the final round node: round splash, then the read-only theme list.
  await page.getByTestId('tree-round-r3').click();
  await page.getByTestId('preview-button').click();
  await expect(page.getByTestId('preview-overlay')).toBeVisible();
  await advanceTo(page, 'final');
  await expect(page.getByTestId('preview-final-themes')).toBeVisible();
  await expect(page.locator('[data-testid^="preview-final-theme-"]')).toHaveCount(6);
  await expect(page.getByTestId('preview-scene')).toContainText('Выбор темы');
  await screenshot(page, '06-final.png');
});
