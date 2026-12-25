import { expect, test, type Page } from '@playwright/test';

import { demoPackageBytes } from './demo-package.js';
import { capture } from './test-utils/artifacts.js';

/**
 * PV03: the preview shell over the mounted editor. The package opens from a
 * question tree node, the layer walks scene and step frames with the keyboard
 * and Esc returns to the same selected node. Later PV tickets fill in the screens;
 * review shots are written only with `SIQRAFT_SHOTS=1` (X06).
 */

async function prepare(page: Page, theme: 'light' | 'dark' = 'light'): Promise<void> {
  await page.addInitScript((mode) => {
    window.localStorage.setItem('siqraft.theme', mode);
    window.localStorage.setItem('siqraft.lang', 'ru');
  }, theme);
}

async function openPackage(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name: 'demo-preview.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(demoPackageBytes()),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.evaluate(() => document.fonts.ready);
}

async function selectQuestion(page: Page): Promise<string> {
  const row = page.locator('[data-testid^="tree-question-"]').first();
  await row.click();
  await expect(row).toHaveAttribute('aria-selected', 'true');
  const nodeId = await row.getAttribute('data-node-id');
  expect(nodeId).not.toBeNull();
  return nodeId ?? '';
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await capture(page, 'PV03', name);
}

test('preview controls are hidden without an open document', async ({ page }) => {
  await prepare(page);
  await page.goto('/');
  await expect(page.getByTestId('preview-button')).toHaveCount(0);
  await expect(page.getByTestId('preview-menu-button')).toHaveCount(0);
});

test('opens from a question node, navigates and Esc returns to the same node', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  const nodeId = await selectQuestion(page);
  await screenshot(page, '01-header-button.png');

  await page.getByTestId('preview-button').click();
  const overlay = page.getByTestId('preview-overlay');
  await expect(overlay).toBeVisible();
  const scene = page.getByTestId('preview-scene');
  const counter = page.getByTestId('preview-counter');

  // A question start opens with the theme announcement, then walks that question.
  await expect(scene).toHaveAttribute('data-kind', 'theme');
  await expect(counter).toHaveText(/\d+ \/ \d+/);
  await screenshot(page, '03-overlay-light.png');

  await page.keyboard.press('ArrowRight');
  await expect(scene).toHaveAttribute('data-kind', 'question');
  const questionCounter = await counter.textContent();

  await page.keyboard.press('Space');
  await expect(counter).not.toHaveText(questionCounter ?? '');

  await page.keyboard.press('ArrowLeft');
  await expect(counter).toHaveText(questionCounter ?? '');

  // The demo package adds a dangling image to the first question, so it has
  // three content/ask frames before the answer screen.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(scene).toHaveAttribute('data-kind', 'answer');

  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
  const row = page.locator(`[data-node-id="${nodeId}"]`);
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('editor-pane')).toBeVisible();
});

test('start menu opens the package from the beginning and Close returns', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await selectQuestion(page);

  await page.getByTestId('preview-menu-button').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.getByTestId('preview-from-start').click();

  const overlay = page.getByTestId('preview-overlay');
  await expect(overlay).toBeVisible();
  await expect(page.getByTestId('preview-scene')).toHaveAttribute('data-kind', 'package');

  await page.getByTestId('preview-close').click();
  await expect(overlay).toBeHidden();
});

test('overlay in the dark app theme', async ({ page }) => {
  await prepare(page, 'dark');
  await openPackage(page);
  await selectQuestion(page);
  await screenshot(page, '02-header-dark.png');

  await page.getByTestId('preview-button').click();
  await expect(page.getByTestId('preview-overlay')).toBeVisible();
  await screenshot(page, '04-overlay-dark.png');
});
