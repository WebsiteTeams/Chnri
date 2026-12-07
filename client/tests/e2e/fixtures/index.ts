import { test as base, expect, type Browser, type Page } from '@playwright/test';
import { API_URL } from '../helpers/env';
import { authFile, type RoleKey } from '../helpers/accounts';
import { WEB_URL } from '../helpers/env';

/**
 * The test object every spec uses. On top of Playwright's own, it watches each
 * test for two things nobody asked a test to check: the API answering with a
 * server error (5xx) and an uncaught error in the page. Either fails the test.
 */
/** An explicit empty session: a bare newContext() would inherit the file's signed-in storageState. */
export const SIGNED_OUT = { cookies: [], origins: [] };

const fastGoto = (page: Page) => {
  const goto = page.goto.bind(page);
  page.goto = ((url: string, options?: Parameters<typeof goto>[1]) => goto(url, { waitUntil: 'domcontentloaded', ...options })) as typeof page.goto;
  return page;
};

export type AsRole = (role: RoleKey | { token: string }, viewport?: { width: number; height: number }) => Promise<Page>;

export const test = base.extend<{ monitor: void; as: AsRole }>({
  /** Opens another signed-in role in its own browser context. Its pages are screenshotted if the test fails, and closed afterwards. */
  as: async ({ browser }, use, testInfo) => {
    const opened: { page: Page; close: () => Promise<void> }[] = [];
    await use(async (role, viewport) => {
      const context = await browser.newContext({ storageState: typeof role === 'object' ? { cookies: [], origins: [{ origin: new URL(WEB_URL).origin, localStorage: [{ name: 'rni_token', value: role.token }] }] } : role === 'public' ? SIGNED_OUT : authFile(role), ...(viewport ? { viewport } : {}) });
      const page = fastGoto(await context.newPage());
      opened.push({ page, close: () => context.close() });
      return page;
    });
    if (testInfo.status !== testInfo.expectedStatus) {
      for (const [i, o] of opened.entries()) {
        await testInfo.attach(`other-role-${i + 1}`, { body: await o.page.screenshot().catch(() => Buffer.alloc(0)), contentType: 'image/png' });
      }
    }
    for (const o of opened) await o.close();
  },

  // pages with many outside images can take long to fire the load event; the interface is ready well before
  page: async ({ page }, use) => {
    await use(fastGoto(page));
  },

  monitor: [async ({ page }, use) => {
    const serverErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('response', (r) => { if (r.url().startsWith(API_URL) && r.status() >= 500) serverErrors.push(`${r.status()} ${r.request().method()} ${r.url().replace(API_URL, '')}`); });
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await use();
    expect.soft(serverErrors, 'the API answered with a server error').toEqual([]);
    expect.soft(pageErrors, 'uncaught error in the page').toEqual([]);
  }, { auto: true }],
});
export { expect };

/** A page signed in as `role`, in its own isolated browser context. */
export async function pageAs(browser: Browser, role: RoleKey, viewport?: { width: number; height: number }): Promise<Page> {
  const context = await browser.newContext({
    storageState: role === 'public' ? undefined : authFile(role),
    ...(viewport ? { viewport } : {}),
  });
  return context.newPage();
}
