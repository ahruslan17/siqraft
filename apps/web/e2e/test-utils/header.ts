import { expect, type Page } from '@playwright/test';

/** RD04: secondary header actions live in the «…» menu. */
export async function openHeaderMenu(page: Page): Promise<void> {
  await page.getByTestId('header-more').click();
  await expect(page.getByRole('menu')).toBeVisible();
}

/** Opens the header «…» menu and clicks the item that keeps an old button testid. */
export async function clickHeaderItem(page: Page, testId: string): Promise<void> {
  await openHeaderMenu(page);
  await page.getByTestId(testId).click();
}

/** Opens the header «…» menu and clicks an item by its accessible name. */
export async function clickHeaderMenuItem(page: Page, name: string | RegExp): Promise<void> {
  await openHeaderMenu(page);
  await page.getByRole('menuitem', { name }).click();
}
