import { Page, expect } from '@playwright/test';

/**
 * Go to a page through the navigation, by its address.
 */
export async function gotoFromSidebar(page: Page, hrefSuffix: string): Promise<void> {
  const link = page.locator(`a[href$="${hrefSuffix}"]:visible`).first();
  // The rail holds the everyday pages; the drawer behind "All" holds the rest.
  if (!(await link.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /^(all|tümü)$/i }).click();
  }
  await link.click();
  await page.waitForURL(new RegExp(`${escapeRe(hrefSuffix)}(\\?|$)`));
}

/** Direct-navigate and assert no redirect to /login (would mean ProtectedRoute kicked us out). */
export async function gotoAuthenticated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page).not.toHaveURL(/\/login/, { timeout: 5_000 });
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
