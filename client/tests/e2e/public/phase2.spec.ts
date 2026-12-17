// Phase 2: account recovery pages, page titles and tags, and the not-found page.
import { scenario, expect } from '../helpers/scenario';
import { expectHealthy, pathOf } from '../helpers/page';
import { anonymous, json } from '../helpers/api';

const pub = { role: 'public' as const, area: 'public' };
// null when the tag is not there (a tag that is absent must not make the test wait)
const meta = async (page: any, selector: string, attr = 'content') => ((await page.locator(selector).count()) ? page.locator(selector).first().getAttribute(attr) : null);

scenario({ ...pub, id: 'P2-REC-01', feature: 'Account recovery', title: 'Login links to Forgot password and the request page gives one answer', expected: 'The login page links to /forgot-password; any email gets the same neutral message', severity: 'High', url: '/forgot-password' },
  async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
    await page.getByPlaceholder('you@example.com').fill('nobody.at.all@qa.test');
    await page.getByRole('button', { name: /Email me a reset link/ }).click();
    await expect(page.getByText(/If an account matches, we have emailed a link/)).toBeVisible();
    await expect(page.getByText(/no account|not found|does not exist/i)).toHaveCount(0);
  });

scenario({ ...pub, id: 'P2-REC-02', feature: 'Account recovery', title: 'A reset link that is missing or wrong says so and offers a new one', expected: 'The reset page shows a clear message and a link to request another', severity: 'High', url: '/reset-password' },
  async ({ page }) => {
    await page.goto('/reset-password');
    await expect(page.getByText(/not valid/i)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Request a new link' })).toBeVisible();
    await page.goto('/reset-password?token=' + 'x'.repeat(43));
    await expect(page.getByText(/not valid/i)).toBeVisible();
    expect(await meta(page, 'meta[name="robots"]')).toContain('noindex');
  });

scenario({ ...pub, id: 'P2-SEO-01', feature: 'Page titles', title: 'Public pages have their own title, description and canonical address', expected: 'Home, About, Contact and a property page each have a different title and a canonical link', severity: 'Medium', url: '/' },
  async ({ page }) => {
    const titles = new Set<string>();
    for (const path of ['/', '/about', '/contact', '/agents', '/projects']) {
      await page.goto(path);
      await expectHealthy(page);
      const title = await page.title();
      titles.add(title);
      expect(await meta(page, 'meta[name="description"]')).toBeTruthy();
      expect(await meta(page, 'link[rel="canonical"]', 'href'), path).toMatch(/^https:\/\/.+/);
      expect(await meta(page, 'meta[property="og:title"]')).toBe(title);
    }
    expect(titles.size).toBe(5);
    const props = (await json(await (await anonymous()).get('/properties?limit=1'))).data;
    await page.goto(`/property/${props[0].slug || props[0].id}`);
    await expect(page.locator('h1').first()).toBeVisible();
    await expect.poll(() => page.title()).toContain(props[0].city);
    expect(await meta(page, 'link[rel="canonical"]', 'href')).toContain('/property/');
    expect(await meta(page, 'meta[name="robots"]')).toBeNull();
  });

scenario({ ...pub, id: 'P2-SEO-02', feature: 'Search tags', title: 'Private pages are marked noindex', expected: 'The login page asks search engines not to index it', severity: 'Medium', url: '/login' },
  async ({ page }) => {
    await page.goto('/login');
    expect(await meta(page, 'meta[name="robots"]')).toContain('noindex');
    expect(await meta(page, 'link[rel="canonical"]', 'href')).toBeNull();
  });

scenario({ ...pub, id: 'P2-404-01', feature: 'Not found', title: 'An unknown address shows the not-found page with its own title', expected: 'A clear page, a not-found title and noindex; the rest of the site still works', severity: 'Medium', url: '/no-such-page' },
  async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { name: /This page has been sold/ })).toBeVisible();
    await expect(page).toHaveTitle(/not found/i);
    expect(await meta(page, 'meta[name="robots"]')).toContain('noindex');
    await page.getByRole('link', { name: /Browse properties/ }).click();
    expect(pathOf(page)).toBe('/properties');
  });

scenario({ ...pub, id: 'P2-404-02', feature: 'Not found', title: 'A property that does not exist is noindex, not generic metadata', expected: 'A missing listing shows a not-found notice, a not-found title and noindex', severity: 'Medium', url: '/property/does-not-exist-123' },
  async ({ page }) => {
    await page.goto('/property/does-not-exist-123');
    await expect(page).toHaveTitle(/not found/i);
    expect(await meta(page, 'meta[name="robots"]')).toContain('noindex');
    expect(await meta(page, 'link[rel="canonical"]', 'href')).toBeNull();
  });
