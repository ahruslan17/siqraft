import { expect, test, type Page } from '@playwright/test';
import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  writePackage,
  type CreatedRef,
} from '@siqraft/core';

import { demoImageBytes, demoPackageBytes } from './demo-package.js';
import { artifactDir, writeShot } from './test-utils/artifacts.js';

/**
 * RD07 acceptance shots: the question content as a document. A question with
 * text and an image in both themes, the block controls on hover and the
 * expanded answer media block.
 */
async function prepare(page: Page, theme: 'light' | 'dark'): Promise<void> {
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

async function selectQuestion(page: Page): Promise<void> {
  await page.locator('[data-kind="question"]').filter({ hasText: 'Какой пражский замок' }).click();
  await expect(page.getByTestId('question-editor')).toBeVisible();
  await expect(page.getByTestId('question-price')).toHaveValue('500');
  await expect(page.locator('img[data-testid^="content-media-"]')).toBeVisible();
}

async function screenshot(page: Page, name: string, ticket = 'RD07'): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, artifactDir(ticket), name);
}

const PORTRAIT_IMAGE = 'portrait-prague.png';
const PORTRAIT_BASE64 =
  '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';

function portraitPackageBytes(): Uint8Array {
  const nextId = createIdGenerator();
  const doc = new Doc(createEmptyPackage(nextId, 'Прага и окрестности'), coreRegistry, {
    newId: nextId,
  });
  const meta = { author: 'user' as const };
  const createdId = (ref: CreatedRef | undefined): string => {
    if (ref === undefined || !('id' in ref)) {
      throw new Error('The portrait fixture operation did not return a created node');
    }
    return ref.id;
  };

  doc.apply(
    {
      op: 'media.add',
      params: {
        category: 'Images',
        name: PORTRAIT_IMAGE,
        data: Uint8Array.from(atob(PORTRAIT_BASE64), (char) => char.charCodeAt(0)),
      },
    },
    meta,
  );
  const round = createdId(
    doc.apply({ op: 'round.add', params: { name: 'Раунд 1' } }, meta).created,
  );
  const theme = createdId(
    doc.apply({ op: 'theme.add', params: { round: { id: round }, name: 'Прага' } }, meta).created,
  );
  const question = createdId(
    doc.apply(
      {
        op: 'question.add',
        params: {
          theme: { id: theme },
          price: 500,
          text: 'Какой пражский замок считается крупнейшим в мире по площади?',
          answers: ['Пражский Град'],
        },
      },
      meta,
    ).created,
  );
  doc.apply(
    {
      op: 'question.setContent',
      params: {
        question: { id: question },
        items: [
          {
            type: 'text',
            value: 'Какой пражский замок считается крупнейшим в мире по площади?',
          },
          { type: 'image', value: PORTRAIT_IMAGE },
          { type: 'text', value: 'Рассмотрите башню собора Святого Вита.' },
        ],
      },
    },
    meta,
  );

  return writePackage(doc.pkg);
}

test('RD07 question text and image, light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await prepare(page, theme);
    await page.goto('/');
    await openDemoPackage(page);
    await selectQuestion(page);
    await screenshot(page, `question-text-image-${theme}.png`);
    if (theme === 'light') {
      await writeShot(page, artifactDir('RDP2'), 'question-small-image-light.png');
    }
  }
});

test('RD07 question image hover controls, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page);
  const image = page.locator('img[data-testid^="content-media-"]');
  await image.hover();
  await expect(page.getByTestId('remove-content-1')).toBeVisible();
  await writeShot(page, artifactDir('RD07'), 'question-image-hover-light.png');
});

test('RD07 expanded answer media, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await openDemoPackage(page);
  await selectQuestion(page);
  await page.getByTestId('answer-content-empty').click();
  await expect(page.getByTestId('answer-content-dropzone')).toBeVisible();
  await page.getByTestId('answer-media-file-image').setInputFiles({
    name: 'answer-prague.png',
    mimeType: 'image/png',
    buffer: Buffer.from(demoImageBytes()),
  });
  await expect(page.locator('img[data-testid^="answer-content-media-"]')).toBeVisible();
  await page.getByTestId('answer-content-dropzone').scrollIntoViewIfNeeded();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await writeShot(page, artifactDir('RD07'), 'answer-media-light.png');
});

test('RDP1 question with portrait image and checked together, light', async ({ page }) => {
  await prepare(page, 'light');
  await page.goto('/');
  await page.getByTestId('open-file').setInputFiles({
    name: 'rdp1.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(portraitPackageBytes()),
  });
  await expect(page.getByTestId('tree-panel')).toContainText('Раунд 1');
  await page.locator('[data-kind="question"]').first().click();
  await expect(page.getByTestId('question-editor')).toBeVisible();
  await expect(page.locator('img[data-testid^="content-media-"]')).toBeVisible();
  await expect(page.locator('img[data-testid^="content-media-"]')).toHaveJSProperty(
    'complete',
    true,
  );
  const together = page.getByTestId('content-together-1');
  await together.check();
  await expect(together).toBeChecked();
  await page.getByTestId('content-media-1').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await screenshot(page, 'question-portrait-together-light.png', 'RDP1');
});
