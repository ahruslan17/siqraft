import { expect, test, type Page } from '@playwright/test';

import {
  AUDIO_QUESTION,
  HTML_QUESTION,
  MISSING_QUESTION,
  TEXT_IMAGE_QUESTION,
  VIDEO_QUESTION,
  mediaPreviewPackageBytes,
} from './preview-media-fixture.js';
import { capture } from './test-utils/artifacts.js';

/**
 * PV06: question and answer media through `media.get`. Images fill the content
 * area with `object-fit: contain`, sound/video start only from the play button,
 * background sound survives step changes, and a dangling file or HTML renders
 * as a card instead of crashing the preview.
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
    name: 'preview-media.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(mediaPreviewPackageBytes()),
  });
  await expect(page.getByTestId('tree-package')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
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

async function advanceToStep(
  page: Page,
  kind: string,
  stepIndex: number,
  limit = 24,
): Promise<void> {
  const scene = page.getByTestId('preview-scene');
  for (let step = 0; step < limit; step += 1) {
    const currentKind = await scene.getAttribute('data-kind');
    const currentStep = await scene.getAttribute('data-step-index');
    if (currentKind === kind && currentStep === String(stepIndex)) {
      return;
    }
    await page.keyboard.press('ArrowRight');
  }
  await expect(scene).toHaveAttribute('data-kind', kind);
  await expect(scene).toHaveAttribute('data-step-index', String(stepIndex));
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await capture(page, 'PV06', name);
}

test('an image fills the question stage with contain', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q1');

  const frame = page.getByTestId('preview-media-image');
  await expect(frame).toBeVisible();
  await expect(page.getByTestId('preview-media-tag')).toContainText('petersburg-gravure.png');

  const image = page.getByTestId('preview-media-image-element');
  await expect(image).toBeVisible();
  expect(await image.evaluate((node) => getComputedStyle(node).objectFit)).toBe('contain');

  const box = await frame.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThan(300);
  await expect(page.getByTestId('preview-question-foot')).toContainText('картинка вписана');
  await screenshot(page, '01-question-image.png');
});

test('text and image share the stage like mockup 04', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q2');

  const heading = page.getByTestId('preview-stage-heading');
  await expect(heading).toContainText(TEXT_IMAGE_QUESTION);
  const image = page.getByTestId('preview-media-image');
  await expect(image).toBeVisible();

  const headingBox = await heading.boundingBox();
  const imageBox = await image.boundingBox();
  expect(headingBox?.y ?? 0).toBeLessThan(imageBox?.y ?? 0);
  await screenshot(page, '02-text-image.png');
});

test('sound starts by key, shows playing and stops on the next step', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q3');

  await expect(page.getByTestId('preview-stage-text')).toContainText(AUDIO_QUESTION);
  const player = page.getByTestId('preview-media-audio');
  await expect(player).toHaveAttribute('data-playing', 'false');
  await expect(player).toContainText('anthem.wav');

  const audioElement = page.getByTestId('preview-media-audio-element');
  expect(await audioElement.evaluate((node) => (node as HTMLAudioElement).paused)).toBe(true);

  // Space on the focused play button starts the sound and must not advance.
  await page.getByTestId('preview-media-play').focus();
  await page.keyboard.press(' ');
  await expect(player).toHaveAttribute('data-playing', 'true');
  await expect(page.getByTestId('preview-scene')).toHaveAttribute('data-step-index', '0');
  expect(await audioElement.evaluate((node) => (node as HTMLAudioElement).paused)).toBe(false);
  await expect(page.getByTestId('preview-media-play')).toContainText('Пауза');
  await screenshot(page, '03-audio-playing.png');

  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('preview-scene')).toHaveAttribute('data-step-index', '1');
  await expect(page.getByTestId('preview-media-audio')).toHaveAttribute('data-playing', 'false');
});

test('video starts by button and renders in the content area', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q4');

  await expect(page.getByTestId('preview-stage-heading')).toContainText(VIDEO_QUESTION);
  const player = page.getByTestId('preview-media-video');
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute('data-playing', 'false');

  await page.getByTestId('preview-media-play').click();
  await expect(player).toHaveAttribute('data-playing', 'true');
  const box = await player.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThan(300);
  await screenshot(page, '04-video.png');
});

test('answer image is shown large under the answer text', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q7');
  await advanceToKind(page, 'answer');
  await advanceToStep(page, 'answer', 1);

  await expect(page.getByTestId('preview-answer-text')).toContainText('Санкт-Петербург');
  const media = page.getByTestId('preview-answer-media');
  await expect(media).toBeVisible();
  const image = page.getByTestId('preview-media-image');
  await expect(image).toBeVisible();
  await expect(page.getByTestId('preview-media-tag')).toContainText('answer-map.png');

  const box = await media.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThan(300);
  await screenshot(page, '05-answer-image.png');
});

test('answer video is shown large under the answer text', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q10');
  await advanceToKind(page, 'answer');
  await advanceToStep(page, 'answer', 1);

  await expect(page.getByTestId('preview-answer-text')).toContainText('Санкт-Петербург');
  const media = page.getByTestId('preview-answer-media');
  await expect(media).toBeVisible();
  const player = page.getByTestId('preview-media-video');
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute('data-playing', 'false');

  await page.getByTestId('preview-media-play').click();
  await expect(player).toHaveAttribute('data-playing', 'true');
  const box = await media.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThan(300);
  await screenshot(page, '08-answer-video.png');
});

test('a missing media file becomes a card, not a crash', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q5');

  await expect(page.getByTestId('preview-stage-heading')).toContainText(MISSING_QUESTION);
  const frame = page.getByTestId('preview-media-image');
  await expect(frame).toContainText('Файл отсутствует');
  await expect(frame).toContainText('missing-map.png');
  await expect(page.getByTestId('preview-question-screen')).toBeVisible();
  await screenshot(page, '06-missing-file.png');
});

test('HTML content is a placeholder card', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q6');

  await expect(page.getByTestId('preview-stage-text')).toContainText(HTML_QUESTION);
  const card = page.getByTestId('preview-media-html');
  await expect(card).toBeVisible();
  await expect(card).toContainText('quiz.html');
  await expect(card).toContainText('HTML не проигрывается');
  await expect(page.locator('iframe')).toHaveCount(0);
  await screenshot(page, '07-html-placeholder.png');
});

test('external media is linked safely and not embedded', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q8');

  const link = page.getByTestId('preview-media-external');
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', 'https://example.com/anthem.mp3');
  await expect(link).toHaveAttribute('rel', 'noreferrer noopener');
  await expect(link).toHaveAttribute('target', '_blank');
});

test('background sound plays under the following content and stops with the scene', async ({
  page,
}) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q9');

  const background = page.getByTestId('preview-background-audio');
  await expect(background).toBeVisible();
  await expect(background).toContainText('anthem.wav');
  await expect(background).toContainText('Фон');

  // Owner decision: no autoplay anywhere, background sound waits for the key.
  await expect(background).toHaveAttribute('data-playing', 'false');
  const element = page.getByTestId('preview-background-audio-element');
  expect(await element.evaluate((node) => (node as HTMLAudioElement).paused)).toBe(true);

  await page.getByTestId('preview-background-play').focus();
  await page.keyboard.press(' ');
  await expect(background).toHaveAttribute('data-playing', 'true');

  // The next step is the ask pause: background media keeps playing.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('preview-scene')).toHaveAttribute('data-step-index', '1');
  await expect(page.getByTestId('preview-background-audio')).toHaveAttribute(
    'data-playing',
    'true',
  );
  await expect(page.getByTestId('preview-question-screen')).toHaveAttribute('data-waiting', 'true');

  // Leaving the question for the answer scene stops and removes the track.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('preview-scene')).toHaveAttribute('data-kind', 'answer');
  await expect(page.getByTestId('preview-background-audio')).toHaveCount(0);
});
