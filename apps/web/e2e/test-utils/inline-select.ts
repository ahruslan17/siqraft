import { expect, type Page } from '@playwright/test';

/**
 * RD06: the editor's text-looking selects open a Menu popover. Clicks the
 * trigger by testid and then the option `<testId>-option-<value>`.
 */
export async function selectInline(page: Page, testId: string, value: string): Promise<void> {
  await page.getByTestId(testId).click();
  const option = page.getByTestId(`${testId}-option-${value}`);
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.getByTestId(`${testId}-menu`)).toHaveCount(0);
}
