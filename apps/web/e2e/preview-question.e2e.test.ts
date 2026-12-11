import { expect, test, type Page } from '@playwright/test';

import {
  ANSWER_EXTRA,
  ANSWER_RIGHT,
  LONG_QUESTION,
  MULTI_STEP_FIRST,
  MULTI_STEP_SECOND,
  REPLIC_QUESTION,
  questionPreviewPackageBytes,
} from './preview-question-fixture.js';
import { capture } from './test-utils/artifacts.js';

/**
 * PV05: question and answer text screens. The fit check is visual in the
 * browser: the stage box never scrolls, long text gets a smaller font, and the
 * minimum size is reported through `data-overflow` for PV07.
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
    name: 'preview-texts.siq',
    mimeType: 'application/x-siq',
    buffer: Buffer.from(questionPreviewPackageBytes()),
  });
  await expect(page.getByTestId('tree-package')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** Starts the preview from a question node; the walk opens with its theme. */
async function openQuestion(page: Page, path: string): Promise<void> {
  await page.getByTestId(`tree-question-${path}`).click();
  await page.getByTestId('preview-button').click();
  await expect(page.getByTestId('preview-overlay')).toBeVisible();
  const scene = page.getByTestId('preview-scene');
  await page.keyboard.press('ArrowRight');
  await expect(scene).toHaveAttribute('data-kind', 'question');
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
  await capture(page, 'PV05', name);
}

interface TextMetrics {
  readonly fontSize: number;
  readonly overflow: string | null;
  readonly textHeight: number;
  readonly boxHeight: number;
  readonly innerScrollH: number;
  readonly innerClientH: number;
}

async function textMetrics(page: Page): Promise<TextMetrics> {
  return page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('[data-testid="preview-stage-text"]');
    const span = box?.querySelector<HTMLElement>('span');
    const inner = document.querySelector<HTMLElement>('[data-testid="preview-inner"]');
    if (
      box === null ||
      box === undefined ||
      span === null ||
      span === undefined ||
      inner === null
    ) {
      throw new Error('Question text is not mounted');
    }
    return {
      fontSize: Number.parseFloat(getComputedStyle(span).fontSize),
      overflow: box.getAttribute('data-overflow'),
      textHeight: span.getBoundingClientRect().height,
      boxHeight: box.clientHeight,
      innerScrollH: inner.scrollHeight,
      innerClientH: inner.clientHeight,
    };
  });
}

function expectInside(metrics: TextMetrics): void {
  expect(metrics.textHeight).toBeLessThanOrEqual(metrics.boxHeight + 1);
  expect(metrics.innerScrollH).toBeLessThanOrEqual(metrics.innerClientH + 1);
}

test('short question text is big and fits the stage without scrolling', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q1');

  await expect(page.getByTestId('preview-stage-text')).toContainText('В 1703 году');
  await expect(page.getByTestId('preview-caption')).toContainText('История');
  await expect(page.getByTestId('preview-caption')).toContainText('100');
  await expect(page.getByTestId('preview-question-foot')).toBeVisible();

  const metrics = await textMetrics(page);
  expect(metrics.overflow).toBe('false');
  expect(metrics.fontSize).toBeGreaterThanOrEqual(48);
  expectInside(metrics);
  await screenshot(page, '01-short-text.png');
});

test('a ~600-character question shrinks but still fits', async ({ page }) => {
  await prepare(page);
  await openPackage(page);

  await openQuestion(page, 'r1.t1.q1');
  const shortSize = (await textMetrics(page)).fontSize;
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('preview-overlay')).toBeHidden();

  await openQuestion(page, 'r1.t1.q2');
  await expect(page.getByTestId('preview-stage-text')).toContainText('Длинный вопрос');
  expect(LONG_QUESTION.length).toBeGreaterThanOrEqual(550);

  const metrics = await textMetrics(page);
  expect(metrics.overflow).toBe('false');
  expect(metrics.fontSize).toBeLessThan(shortSize);
  expect(metrics.fontSize).toBeGreaterThanOrEqual(18);
  expectInside(metrics);
  await screenshot(page, '02-long-text-600.png');
});

test('very long text stops at the minimum readable size and flags overflow', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q4');

  const metrics = await textMetrics(page);
  expect(metrics.fontSize).toBe(18);
  expect(metrics.overflow).toBe('true');
  await expect(page.getByTestId('preview-stage-text')).toHaveAttribute('data-overflow', 'true');
});

test('multi-step text keeps earlier content and the ask step shows the question', async ({
  page,
}) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q3');

  const scene = page.getByTestId('preview-scene');
  await expect(scene).toHaveAttribute('data-step-index', '0');
  await expect(page.getByTestId('preview-stage-text')).toContainText(MULTI_STEP_FIRST);

  await page.keyboard.press('ArrowRight');
  await expect(scene).toHaveAttribute('data-step-index', '1');
  const stageText = page.getByTestId('preview-stage-text');
  await expect(stageText).toContainText(MULTI_STEP_FIRST);
  await expect(stageText).toContainText(MULTI_STEP_SECOND);
  await screenshot(page, '03-multi-step-text.png');

  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('preview-question-screen')).toHaveAttribute('data-waiting', 'true');
  await expect(page.getByTestId('preview-question-foot')).toContainText('Ожидание ответа');
  await expect(stageText).toContainText(MULTI_STEP_SECOND);
});

test('replic text becomes a host caption, not stage text', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t3.q2');

  const stageText = page.getByTestId('preview-stage-text');
  await expect(stageText).toContainText(REPLIC_QUESTION);
  await expect(stageText).not.toContainText('Ведущий напоминает');

  const hostLines = page.getByTestId('preview-host-lines');
  await expect(hostLines).toBeVisible();
  await expect(hostLines).toContainText('Ведущий напоминает');
});

test('media and background items stay placeholders for PV06', async ({ page }) => {
  await prepare(page);
  await openPackage(page);

  await openQuestion(page, 'r1.t3.q3');
  const media = page.locator('[data-testid="preview-media-placeholder"]');
  await expect(media).toHaveCount(1);
  await expect(media).toHaveAttribute('data-media-type', 'image');
  await expect(media).toContainText('map.png');
  await expect(media).toContainText('PV06');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('preview-overlay')).toBeHidden();

  await openQuestion(page, 'r1.t3.q4');
  const background = page.getByTestId('preview-background-note');
  await expect(background).toBeVisible();
  await expect(background).toContainText('theme.mp3');
  await expect(background).toContainText('PV06');
});

test('special question badge shows the localized type and in-game description', async ({
  page,
}) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t3.q1');

  const special = page.getByTestId('preview-special');
  await expect(special).toBeVisible();
  await expect(special).toContainText('Спецвопрос · stake');
  await expect(page.getByTestId('preview-special-title')).toHaveText('Вопрос со ставкой');
  await expect(special).toContainText('В игре:');
  await expect(special).toContainText('аукцион');
  await expect(special).toContainText('История');
  await screenshot(page, '04-special-badge.png');
});

test('special question badge is localized in English', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('siqraft.theme', 'light');
    window.localStorage.setItem('siqraft.lang', 'en');
  });
  await openPackage(page);
  await openQuestion(page, 'r1.t3.q1');

  const special = page.getByTestId('preview-special');
  await expect(special).toContainText('Special question · stake');
  await expect(page.getByTestId('preview-special-title')).toHaveText('Auction question');
  await expect(special).toContainText('In the game:');
});

test('answer screen shows the right answer big and then answer content text', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t2.q1');
  await advanceToKind(page, 'answer');
  await advanceToStep(page, 'answer', 0);

  const answerText = page.getByTestId('preview-answer-text');
  await expect(answerText).toContainText(ANSWER_RIGHT);
  await expect(page.getByTestId('preview-answer-content-text')).toHaveCount(0);
  await screenshot(page, '05-answer.png');

  await page.keyboard.press('ArrowRight');
  await advanceToStep(page, 'answer', 1);
  await expect(answerText).toContainText(ANSWER_RIGHT);
  await expect(page.getByTestId('preview-answer-content-text')).toContainText(ANSWER_EXTRA);
  await expect(page.getByTestId('preview-answer-content-text')).not.toContainText(ANSWER_RIGHT);
  await screenshot(page, '06-answer-content.png');
});

test('fallback answer content does not repeat the right answer', async ({ page }) => {
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t2.q2');
  await advanceToKind(page, 'answer');
  await advanceToStep(page, 'answer', 0);
  await expect(page.getByTestId('preview-answer-text')).toContainText('Москва');

  await page.keyboard.press('ArrowRight');
  await advanceToStep(page, 'answer', 1);
  await expect(page.getByTestId('preview-answer-text')).toHaveCount(1);
  await expect(page.getByTestId('preview-answer-content-text')).toHaveCount(0);
});

test('question and answer fit at 1280x720', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await prepare(page);
  await openPackage(page);
  await openQuestion(page, 'r1.t1.q1');

  const metrics = await textMetrics(page);
  expect(metrics.overflow).toBe('false');
  expectInside(metrics);
  await screenshot(page, '07-short-text-1280x720.png');

  await advanceToKind(page, 'answer');
  await advanceToStep(page, 'answer', 0);
  const inner = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('[data-testid="preview-inner"]');
    if (element === null) {
      throw new Error('Preview inner is not mounted');
    }
    return { scrollH: element.scrollHeight, clientH: element.clientHeight };
  });
  expect(inner.scrollH).toBeLessThanOrEqual(inner.clientH + 1);
  await expect(page.getByTestId('preview-answer-text')).toBeVisible();
});
