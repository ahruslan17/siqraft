import { expect, test, type Page } from '@playwright/test';

import { capture } from './test-utils/artifacts.js';
import { warningsPackageBytes } from './preview-warnings-fixture.js';

/**
 * PV07: the warnings panel lists the last validator findings for the scene node
 * plus the scene checks (no right answer, missing media, unknown type, final
 * theme, text overflow, HTML), stays out of the stage, and jumps back to the
 * editor node.
 */

async function prepare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('siqraft.theme', 'light');
    window.localStorage.setItem('siqraft.lang', 'ru');
  });
}

async function openPackage(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name: 'preview-warnings.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(warningsPackageBytes()),
  });
  await expect(page.getByTestId('tree-package')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** Runs the validator once, like the owner pressing «Проверить» before a preview. */
async function validate(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Проверить', exact: true }).click();
  const panel = page.getByTestId('validation-panel');
  await expect(panel).toBeVisible();
  // The preview reads the last `doc.issues`; wait until they are loaded.
  await expect(panel).toContainText('Превышен лимит');
}

async function openQuestion(page: Page, path: string): Promise<void> {
  await page.getByTestId(`tree-question-${path}`).click();
  await page.getByTestId('preview-button').click();
  await expect(page.getByTestId('preview-overlay')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('preview-scene')).toHaveAttribute('data-kind', 'question');
}

async function advanceToKind(page: Page, kind: string, limit = 24): Promise<void> {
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
  await capture(page, 'PV07', name);
}

test('collapsed badge, expanded list and go-to-node on one question', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await validate(page);
  await openQuestion(page, 'r1.t1.q1');
  // The unknown type opens with its badge; step 1 is the question content.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('preview-scene')).toHaveAttribute('data-step-index', '1');

  // The text+image layout clamps the heading; the hidden text must be reported.
  const heading = page.getByTestId('preview-stage-heading');
  expect(await heading.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);

  const toggle = page.getByTestId('preview-warnings-toggle');
  // Five scene checks plus the validator's value-limit finding.
  await expect(toggle).toHaveAttribute('data-count', '6');
  const count = Number(await toggle.getAttribute('data-count'));
  await expect(page.getByTestId('preview-warnings-count')).toHaveText(String(count));
  await expect(toggle).toHaveAttribute('data-tone', 'warning');
  await expect(page.getByTestId('preview-warnings-panel')).toHaveCount(0);
  await screenshot(page, '01-panel-collapsed.png');

  await toggle.click();
  const panel = page.getByTestId('preview-warnings-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-count', String(count));
  await expect(panel).toContainText('Правильного ответа нет');
  await expect(panel).toContainText('Файл «missing.png» отсутствует');
  await expect(panel).toContainText('Тип вопроса «mystery» не поддерживается');
  await expect(panel).toContainText('HTML-контент не показывается');
  await expect(panel).toContainText('Текст не влезает на экран');
  await expect(panel).toContainText('Превышен лимит');

  // The docked panel must not sit on top of the question stage.
  const screenBox = await page.getByTestId('preview-scene').boundingBox();
  const panelBox = await panel.boundingBox();
  expect((screenBox?.x ?? 0) + (screenBox?.width ?? 0)).toBeLessThanOrEqual(panelBox?.x ?? 0);
  await screenshot(page, '02-panel-expanded.png');

  await page.getByTestId('preview-warning-go').first().click();
  await expect(page.getByTestId('preview-overlay')).toHaveCount(0);
  await expect(page.getByTestId('tree-question-r1.t1.q1')).toHaveAttribute('aria-selected', 'true');
  await screenshot(page, '03-go-to-node.png');
});

test('text that does not fit at the minimum size is reported', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q3');

  const stage = page.getByTestId('preview-stage-text');
  await expect(stage).toHaveAttribute('data-overflow', 'true');
  const toggle = page.getByTestId('preview-warnings-toggle');
  await expect(toggle).toHaveAttribute('data-count', '1');
  await toggle.click();
  await expect(page.getByTestId('preview-warnings-panel')).toContainText('минимальном кегле');
});

test('final screen warns about themes the game drops', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await page.getByTestId('tree-round-r2').click();
  await page.getByTestId('preview-button').click();
  await expect(page.getByTestId('preview-overlay')).toBeVisible();
  await advanceToKind(page, 'final', 4);

  await expect(page.getByTestId('preview-warnings-count')).toHaveText('2');
  await page.getByTestId('preview-warnings-toggle').click();
  const panel = page.getByTestId('preview-warnings-panel');
  await expect(panel).toContainText('не играется');
  await expect(panel).toContainText('«#1»');
  await expect(panel).toContainText('«Пустая тема»');
  await expect(panel).toContainText('Перейти к узлу');
});

test('the answer hint uses plain language instead of content jargon', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q2');
  await advanceToKind(page, 'answer', 8);

  const screen = page.getByTestId('preview-answer-screen');
  await expect(screen).toContainText('затем медиа ответа');
  await expect(screen).not.toContainText('answer-содержимое');
});
