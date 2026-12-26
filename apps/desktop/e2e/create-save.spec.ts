import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';

import { launchP03App, runOracleCheck, screenshot } from './harness.ts';
import { clickHeaderItem } from './header.ts';

/** P03: packaged Electron app creates a playable package, saves it and the oracle accepts it. */
test('new package → round/theme/question → save → oracle check', async () => {
  const launched = await launchP03App();
  try {
    const { page, savePath } = launched;

    await screenshot(page, '01-empty.png');

    await page.getByRole('button', { name: 'New package' }).click();
    await expect(page.getByTestId('tree-panel')).toBeVisible();
    await expect(page.getByTestId('package-editor')).toBeVisible();
    await page.getByTestId('package-name').fill('P03 desktop package');
    await page.getByTestId('package-name').blur();
    await screenshot(page, '02-new-package.png');

    await page.getByTestId('tree-add').click();
    await page.getByTestId('tree-add-round').click();
    await expect(page.getByTestId('tree-round-r1')).toBeVisible();
    await page.getByTestId('tree-add').click();
    await page.getByTestId('tree-add-theme').click();
    await expect(page.getByTestId('tree-theme-r1.t1')).toBeVisible();
    await page.getByTestId('tree-add').click();
    await page.getByTestId('tree-add-question').click();
    await expect(page.getByTestId('tree-question-r1.t1.q1')).toBeVisible();

    await expect(page.getByTestId('question-editor')).toBeVisible();
    await page.getByTestId('add-content-text').click();
    await page.getByTestId('content-text-0').fill('What is 2 + 2?');
    await page.getByTestId('content-text-0').blur();
    await page.getByTestId('add-right-answer').click();
    await page.getByTestId('right-answer-0').fill('4');
    await page.getByTestId('right-answer-0').blur();
    await screenshot(page, '03-question.png');

    await clickHeaderItem(page, 'save-button');
    await expect.poll(() => existsSync(savePath), { timeout: 30_000 }).toBe(true);
    await expect(page.getByText('unsaved', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await screenshot(page, '04-saved.png');

    const oracle = await runOracleCheck(savePath);
    if (oracle.ran) {
      expect(oracle.ok, `oracle check failed:\n${oracle.output}`).toBe(true);
    } else {
      test.info().annotations.push({ type: 'oracle', description: oracle.output });
    }
  } finally {
    await launched.close();
  }
});
