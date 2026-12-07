// The bank auction screens at the eight sizes: no sideways scroll, no content on
// the screen edge, a way to navigate, working forms.
import { scenario, expect } from '../helpers/scenario';
import { settle } from '../helpers/page';
import { newSubmitter, publishedListing, readyListing, submittedListing } from '../helpers/bank';
import type { Page, TestInfo } from '@playwright/test';
import fs from 'node:fs';
import nodePath from 'node:path';
import { REPORT_DIR } from '../helpers/env';

const SIZES = [[1920, 1080], [1440, 900], [1366, 768], [1024, 768], [768, 1024], [430, 932], [390, 844], [375, 812]];
const SHOT = new Set([1920, 375]);

async function check(page: Page, path: string, w: number, h: number, name: string, info: TestInfo, problems: string[]) {
  await page.goto(path);
  await settle(page).catch(() => {});
  await page.waitForTimeout(300);
  const m = await page.evaluate(() => {
    const vis = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const head = document.querySelector('main h1, main h2');
    const wide = [...document.querySelectorAll('main *')].filter((el) => { const r = el.getBoundingClientRect(); return r.right > innerWidth + 2 && vis(el) && !el.closest('.table-wrap, .pills, .chipset, .ba-steps, pre, [style*="overflow"]'); }).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 36)}`);
    return {
      over: document.documentElement.scrollWidth - innerWidth, wide, edge: head ? Math.round(head.getBoundingClientRect().left) : 99,
      nav: [...document.querySelectorAll('header nav a, aside nav a')].filter(vis).length + [...document.querySelectorAll('.nav-burger, .app-menu-btn, .au-burger')].filter(vis).length,
      broken: [...document.images].filter((i) => { const r = i.getBoundingClientRect(); return r.top < innerHeight && r.width > 8 && i.complete && !i.naturalWidth; }).length,
      text: document.body.innerText.length,
    };
  });
  if (m.over > 1) problems.push(`${path}: sideways scroll ${m.over}px${m.wide.length ? ` (${m.wide.join(', ')})` : ''}`);
  if (w <= 600 && m.edge < 8 && !path.startsWith('/dashboard')) problems.push(`${path}: heading ${m.edge}px from the edge`);
  if (!m.nav) problems.push(`${path}: no navigation`);
  if (m.broken) problems.push(`${path}: ${m.broken} broken image(s)`);
  if (m.text < 40) problems.push(`${path}: nearly empty`);
  if (SHOT.has(w) || problems.length) {
    const dir = nodePath.join(REPORT_DIR, 'screens'); fs.mkdirSync(dir, { recursive: true });
    const file = nodePath.join(dir, `bankauction-${w}x${h}-${name}.png`);
    await page.screenshot({ path: file });
    await info.attach(`${w}x${h}-${name}`, { path: file, contentType: 'image/png' });
  }
}

for (const [w, h] of SIZES) {
  scenario({ id: `BA-RESP-${w}`, role: 'public', area: 'responsive', feature: `Bank auction responsive: ${w}×${h}`, title: `Public pages at ${w}×${h}`, expected: 'The list, filters, a detail page and the enquiry form fit without sideways scroll or unusable controls', severity: 'Low', url: '/bank-auction-properties*' },
    async ({ as }, info) => {
      info.setTimeout(120_000);
      const { slug } = await publishedListing();
      const page = await as('public', { width: w, height: h });
      const problems: string[] = [];
      await check(page, '/bank-auction-properties', w, h, 'list', info, problems);
      if (w <= 980) {
        await page.getByRole('button', { name: /Filters/ }).click();
        await expect(page.getByRole('complementary', { name: 'Filters' })).toBeVisible();
        const box = await page.getByRole('complementary', { name: 'Filters' }).boundingBox();
        if (box && box.x + box.width > w + 1) problems.push('the filter panel is wider than the screen');
        await page.getByRole('button', { name: 'Close filters' }).click();
      }
      await check(page, `/bank-auction-properties/${slug}`, w, h, 'detail', info, problems);
      const form = page.locator('form').filter({ hasText: 'Ask about this property' });
      if (!(await form.getByRole('button', { name: 'Send Enquiry' }).isVisible())) problems.push('the enquiry form is not usable');
      expect(problems, problems.join('\n')).toEqual([]);
    });

  scenario({ id: `BA-RESP-SUB-${w}`, role: 'owner', area: 'responsive', feature: `Bank auction responsive: ${w}×${h}`, title: `Submitter screens at ${w}×${h}`, expected: 'My listings, the form steps and the status page fit and their controls can be used', severity: 'Low', url: '/dashboard/bank-auction*' },
    async ({ as }, info) => {
      info.setTimeout(120_000);
      const sub = await newSubmitter('owner');
      const id = await readyListing(sub);
      await submittedListing(sub);
      const page = await as({ token: sub.token }, { width: w, height: h });
      const problems: string[] = [];
      await check(page, '/dashboard/bank-auctions', w, h, 'my-listings', info, problems);
      for (const step of [1, 3, 5, 7, 8]) {
        await page.goto(`/dashboard/bank-auction/${id}/edit`);
        await settle(page);
        await page.locator('.ba-steps button').nth(step - 1).click();
        await page.waitForTimeout(200);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (over > 1) problems.push(`form step ${step}: sideways scroll ${over}px`);
        const nextBtn = page.getByRole('button', { name: step === 8 ? /Submit for verification/ : /^Next/ });
        if (!(await nextBtn.isVisible())) problems.push(`form step ${step}: the main button is not visible`);
      }
      await check(page, `/dashboard/bank-auction/${id}/edit`, w, h, 'form', info, problems);
      expect(problems, problems.join('\n')).toEqual([]);
    });

  scenario({ id: `BA-RESP-ADM-${w}`, role: 'admin', area: 'responsive', feature: `Bank auction responsive: ${w}×${h}`, title: `Administrator screens at ${w}×${h}`, expected: 'The overview, a queue, the review page and the plans page fit', severity: 'Low', url: '/dashboard/admin/bank-auctions*' },
    async ({ as }, info) => {
      info.setTimeout(120_000);
      const sub = await newSubmitter('owner');
      const id = await submittedListing(sub);
      const page = await as('admin', { width: w, height: h });
      const problems: string[] = [];
      await check(page, '/dashboard/admin/bank-auctions', w, h, 'admin-overview', info, problems);
      await check(page, '/dashboard/admin/bank-auctions?tab=pending', w, h, 'admin-queue', info, problems);
      await check(page, `/dashboard/admin/bank-auctions/${id}`, w, h, 'admin-review', info, problems);
      await check(page, '/dashboard/admin/subscriptions', w, h, 'admin-plans', info, problems);
      expect(problems, problems.join('\n')).toEqual([]);
    });
}
