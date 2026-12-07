import { expect, type Page } from '@playwright/test';

/** Waits until the page has finished loading its data (no spinners or skeletons left). */
export async function settle(page: Page) {
  await page.waitForLoadState('domcontentloaded');
  await expect(page.locator('.page-loading:visible, .spinner:visible, .skel:not(.ss-pic):visible')).toHaveCount(0, { timeout: 20_000 });
}

/** The page rendered real content: not the 404 page, not a load error, not an endless spinner. */
export async function expectHealthy(page: Page) {
  await settle(page);
  await expect(page.getByText('This page has been sold'), 'the 404 page is showing').toHaveCount(0);
  await expect(
    page.getByRole('alert').filter({ hasText: /could not load|went wrong|cannot reach the server|unable to load/i }),
    'a load error is showing',
  ).toHaveCount(0);
  await expect(page.locator('h1, h2, h3').first(), 'the page has no heading').toBeVisible();
}

/** The input inside the "Field" whose label says . (The app's labels are not linked to their inputs, so getByLabel cannot be used.) */
export const field = (page: Page, label: string | RegExp) =>
  page.locator('.field').filter({ has: page.locator('label', { hasText: label }) }).locator('input, select, textarea').first();

export const pathOf = (page: Page) => new URL(page.url()).pathname;

/** Signs in through the real login form. `staff` uses the separate /staff/login page. */
export async function loginThroughForm(page: Page, email: string, password: string, opts: { staff?: boolean; tab?: string } = {}) {
  if (opts.staff) { // staff and admins have their own page
    await page.goto('/staff/login');
    await page.getByPlaceholder('name@company.com').fill(email);
    await page.getByPlaceholder('Your password').fill(password);
    await page.locator('form').getByRole('button', { name: /^Sign in/ }).click();
    return;
  }
  await page.goto('/login');
  if (opts.tab) await page.getByRole('tab', { name: new RegExp(opts.tab, 'i') }).or(page.getByRole('button', { name: new RegExp(`^${opts.tab}`, 'i') })).first().click();
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByPlaceholder('Enter your password').fill(password);
  await page.locator('form').getByRole('button', { name: /^Login/ }).click();
}

/** Opens the user menu in the top bar and logs out. */
export async function logoutThroughMenu(page: Page) {
  await page.locator('.usermenu-btn').first().click();
  await page.getByRole('button', { name: 'Log out' }).click();
}

/** A unique, recognisable value for records the tests create. */
export const qa = (label: string) => `QA-E2E ${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e3)}`;
