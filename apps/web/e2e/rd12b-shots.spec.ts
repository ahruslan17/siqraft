import { expect, test, type Page } from '@playwright/test';
import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  writePackage,
  type CreatedRef,
} from '@siqraft/core';

import { demoPackageBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { clickHeaderItem } from './test-utils/header.js';

/**
 * RD12b acceptance shots: the media panel with used, unused and missing files
 * (light and dark), tile actions on hover, and the empty state (light).
 */

function createdId(ref: CreatedRef | undefined): string {
  if (ref === undefined || !('id' in ref)) {
    throw new Error('Expected a created node');
  }
  return ref.id;
}

function cleanPackageBytes(): Uint8Array {
  const nextId = createIdGenerator();
  const doc = new Doc(createEmptyPackage(nextId, 'Пустой пакет'), coreRegistry, {
    newId: nextId,
  });
  const meta = { author: 'user' as const };
  const round = createdId(
    doc.apply({ op: 'round.add', params: { name: 'Раунд 1' } }, meta).created,
  );
  const theme = createdId(
    doc.apply({ op: 'theme.add', params: { round: { id: round }, name: 'Тема' } }, meta).created,
  );
  doc.apply(
    {
      op: 'question.add',
      params: {
        theme: { id: theme },
        price: 100,
        text: 'Вопрос без медиа?',
        answers: ['Да'],
      },
    },
    meta,
  );
  return writePackage(doc.pkg);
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
    name: 'rd12b.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(bytes),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.getByRole('button', { name: 'Свернуть' }).click();
  await expect(page.getByRole('button', { name: 'Развернуть' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function openMedia(page: Page, bytes: Uint8Array): Promise<void> {
  await openPackage(page, bytes);
  await clickHeaderItem(page, 'show-media');
  const panel = page.getByTestId('media-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('media-card-Images-prague.png')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => document.fonts.ready);
  await writeShot(page, artifactDir('RD12b'), name);
}

for (const theme of ['light', 'dark'] as const) {
  test(`RD12b media list with missing and unused files, ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await openMedia(page, demoPackageBytes());
    const panel = page.getByTestId('media-panel');
    await expect(panel.getByTestId('media-card-Images-zamek.png')).toContainText('Не используется');
    await expect(panel.getByTestId('media-card-Images-orloj.jpg')).toContainText(
      'Файл отсутствует',
    );
    await screenshot(page, `media-${theme}.png`);
  });
}

test('RD12b media tile actions on hover, light', async ({ page }) => {
  await prepare(page, 'light');
  await openMedia(page, demoPackageBytes());
  const card = page.getByTestId('media-card-Images-zamek.png');
  await card.hover();
  const actions = page.getByTestId('media-rename-Images-zamek.png');
  await expect(actions).toBeVisible();
  await expect(page.getByTestId('media-remove-Images-zamek.png')).toBeVisible();
  await expect(actions.locator('xpath=..')).toHaveCSS('opacity', '1');
  await page.evaluate(() => document.fonts.ready);
  await writeShot(page, artifactDir('RD12b'), 'media-hover-light.png');
});

test('RD12b media empty state, light', async ({ page }) => {
  await prepare(page, 'light');
  await openPackage(page, cleanPackageBytes());
  await clickHeaderItem(page, 'show-media');
  const panel = page.getByTestId('media-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Медиа нет');
  await screenshot(page, 'media-empty-light.png');
});
