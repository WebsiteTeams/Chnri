// The buyer has no dashboard shell: they use the public site and /account pages.
import { scenario, expect, test } from '../helpers/scenario';
import { authFile } from '../helpers/accounts';
import { SIGNED_OUT } from '../fixtures';
import { expectHealthy, field, pathOf, qa } from '../helpers/page';
import { anonymous, asRole, json, asAccount } from '../helpers/api';
import { visitsAndShortlistSuite, accountSuite } from '../helpers/shared-suites';
import { registerFresh } from '../helpers/fresh';
import { PASSWORD, FRESH_PASSWORD } from '../helpers/accounts';

test.use({ storageState: authFile('buyer') });
const base = { role: 'buyer' as const, area: 'feature' };

scenario({ ...base, id: 'BUYER-DASH-01', feature: 'Signed-in navigation', area: 'dashboard', title: 'Account menu', expected: 'The header shows the buyer\'s menu with My Enquiries, Site Visits, Shortlist, Account Settings and Log out, and no dashboard link', severity: 'High', url: '/' },
  async ({ page }) => {
    await page.goto('/');
    await expectHealthy(page);
    await page.locator('.usermenu-btn').first().click();
    const menu = page.locator('.usermenu .dropdown');
    for (const item of ['My Enquiries', 'My Site Visits', 'Shortlist', 'Account Settings', 'Log out']) await expect.soft(menu.getByText(item).first(), item).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Rental Management' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: /^Dashboard$/ })).toHaveCount(0);
    await expect(page.locator('header').getByRole('link', { name: 'Post Property' })).toHaveCount(0);
    // buyers have no public profile page: linking them there only shows "Profile not found"
    await expect(menu.getByRole('link', { name: 'Public Profile' })).toHaveCount(0);
  });

for (const [i, [label, path]] of ([['My Enquiries', '/account/enquiries'], ['My Site Visits', '/account/visits'], ['Shortlist', '/account/shortlist'], ['Account Settings', '/account/settings']] as [string, string][]).entries()) {
  scenario({ ...base, id: `BUYER-NAV-0${i + 1}`, feature: `Navigation: ${label}`, area: 'navigation', title: 'Menu item, refresh and direct address', expected: `"${label}" opens ${path}; refresh and a direct visit keep the buyer there`, severity: 'High', url: path },
    async ({ page }) => {
      await page.goto('/');
      await page.locator('.usermenu-btn').first().click();
      await page.locator('.usermenu .dropdown').getByRole('link', { name: label }).click();
      await page.waitForURL((u) => u.pathname === path);
      await expectHealthy(page);
      await page.reload();
      await expectHealthy(page);
      expect(pathOf(page)).toBe(path);
    });
}

accountSuite('buyer', 'BUYER', '/account/settings');
visitsAndShortlistSuite('buyer', 'BUYER', { visits: '/account/visits', shortlist: '/account/shortlist' });

scenario({ ...base, id: 'BUYER-ENQ-01', feature: 'Enquiries', title: 'A signed-in buyer\'s enquiry is prefilled and tracked', expected: 'The enquiry form is prefilled with the buyer\'s name; after sending, the enquiry appears under My Enquiries', severity: 'High', url: '/property/:slug' },
  async ({ page }) => {
    const props = (await json(await (await anonymous()).get('/properties?limit=5'))).data as any[];
    const target = props[3];
    const me = (await json(await (await asRole('buyer')).get('/auth/me'))).user;
    await page.goto(`/property/${target.slug}`);
    await expect(page.getByPlaceholder('Full name')).toHaveValue(me.name);
    await page.getByPlaceholder('10 digit mobile').fill(me.phone && /^\d{10}$/.test(me.phone) ? me.phone : '9811100002');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Send Enquiry' }).click();
    await expect(page.getByRole('heading', { name: 'Enquiry sent!' })).toBeVisible();
    await page.goto('/account/enquiries');
    await expectHealthy(page);
    await expect(page.getByText(target.title).first()).toBeVisible();
  });

scenario({ ...base, id: 'BUYER-VISIT-BOT-01', feature: 'Site visit assistant', title: 'The assistant asks for a day and a time between 9 AM and 6 PM', expected: 'A later day offers 9:00 AM to 6:00 PM in half hours; picking a time books the visit with that time', severity: 'High', url: '/property/:slug' },
  async ({ page }) => {
    const props = (await json(await (await anonymous()).get('/properties?limit=12'))).data as any[];
    const book = page.getByRole('button', { name: 'Book a site visit' }).first();
    for (const target of props) { // a listing that is still open for visits
      await page.goto(`/property/${target.slug}`);
      await expectHealthy(page);
      if (await book.waitFor({ timeout: 4000 }).then(() => true, () => false)) break;
    }
    await book.click();
    const feed = page.locator('.bot-feed');
    await expect(feed.getByText('Which day works for you?')).toBeVisible();
    // a day well ahead, so the whole 9 to 6 grid is open whatever the time now
    await feed.locator('.flow-option').nth(5).click();
    await expect(feed.getByText('What time suits you?')).toBeVisible();
    const times = feed.locator('.flow-times .flow-option');
    await expect(times).toHaveCount(19);
    await expect(times.first()).toHaveText('9:00 AM');
    await expect(times.last()).toHaveText('6:00 PM');
    await times.filter({ hasText: /^2:30 PM$/ }).click();
    await feed.getByPlaceholder('Full name').fill('Visit Bot Buyer');
    await feed.getByRole('button', { name: 'Next' }).click();
    await feed.getByPlaceholder('10 digit mobile').fill('9811100077');
    await feed.getByRole('button', { name: 'Next' }).click();
    await feed.getByRole('button', { name: 'Skip' }).click();
    await feed.getByRole('checkbox').check();
    await feed.getByRole('button', { name: 'Request visit' }).click();
    await expect(feed.getByText(/Visit requested for .* at 14:30/)).toBeVisible();
    const mine = (await json(await (await asRole('buyer')).get('/bots/visits'))).data as any[];
    expect(mine.some((v) => v.visit_time === '14:30' && v.slot === 'afternoon')).toBe(true);
  });

scenario({ ...base, id: 'BUYER-ENQ-PAGE-01', feature: 'Enquiries', title: 'My enquiries are paged and each listing appears once', expected: 'The API pages the enquiries a buyer sent and never lists one property twice', severity: 'Medium', url: '/account/enquiries' },
  async ({ page }) => {
    const api = await asRole('buyer');
    const r = await json(await api.get('/leads?limit=1'));
    expect(r.pages).toBe(r.total || 1);
    const ids = (await json(await api.get(`/leads?limit=50`))).data.map((l: any) => l.property_id || l.project_id || l.service_id || l.bank_auction_id || l.id);
    expect(new Set(ids).size).toBe(ids.length);
    await page.goto('/account/enquiries?page=1');
    await expectHealthy(page);
    await expect(page.getByRole('heading', { name: 'My enquiries' })).toBeVisible();
  });

scenario({ ...base, id: 'BUYER-PW-01', feature: 'Password', title: 'Change password through Account settings', expected: 'The password change form saves, the new password signs in, the old one no longer does', severity: 'High', url: '/account/settings' },
  async ({ browser }) => {
    const u = await registerFresh('buyer', 'pwchange');
    const page = await (await browser.newContext({ storageState: SIGNED_OUT })).newPage();
    try {
      await page.goto('/login?role=buyer');
      await page.getByPlaceholder('you@example.com').fill(u.email);
      await page.getByPlaceholder('Enter your password').fill(FRESH_PASSWORD);
      await page.locator('form').getByRole('button', { name: /^Login/ }).click();
      await page.waitForURL((x) => x.pathname === '/');
      await page.goto('/account/settings');
      await field(page, 'Current password').fill(FRESH_PASSWORD);
      await field(page, /^New password/).fill('Buyer-Fresh-Quill-31');
      await field(page, 'Confirm new password').fill('Buyer-Fresh-Quill-31');
      await page.getByRole('button', { name: /Change password|Update password/ }).click();
      await expect(page.getByText('Password changed')).toBeVisible();
      const ctx = await anonymous();
      expect((await ctx.post('/auth/login', { email: u.email, password: FRESH_PASSWORD })).status()).toBe(401);
      expect((await (await asAccount(u.email, 'Buyer-Fresh-Quill-31')).get('/auth/me')).status()).toBe(200);
    } finally { await page.context().close(); }
  });

scenario({ ...base, id: 'BUYER-PERM-01', feature: 'Buyer permissions', area: 'security', title: 'A buyer cannot post or manage anything', expected: 'Posting properties, projects, services, imports, microsites and every admin route refuse a buyer', severity: 'Critical', url: '/api/*' },
  async () => {
    const api = await asRole('buyer');
    for (const [m, p] of [['post', '/properties'], ['post', '/projects'], ['post', '/services'], ['post', '/property-imports/analyze'], ['get', '/admin/users'], ['get', '/admin/overview'], ['get', '/leads/mine']] as const) {
      const res = m === 'post' ? await api.post(p, {}) : await api.get(p);
      expect.soft([403], `${m.toUpperCase()} ${p} answered ${res.status()}`).toContain(res.status());
    }
    // a microsite for somebody else's listing: refused even with a valid request
    const listing = (await json(await (await anonymous()).get('/properties?limit=1'))).data[0];
    const site = await api.post('/microsites', { entity_type: 'property', entity_id: listing.id, template_id: 'property-showcase', sections: [{ sectionType: 'hero', sectionData: {}, settings: {} }] });
    expect.soft([403, 404], `POST /microsites for another user's listing answered ${site.status()}`).toContain(site.status());
  });

scenario({ ...base, id: 'BUYER-RENT-01', feature: 'Rental management', title: 'Rental management for a buyer without a team', expected: 'The page opens and says there is no organization; a buyer cannot create one', severity: 'Medium', url: '/rentals' },
  async ({ page }) => {
    await page.goto('/rentals');
    await expectHealthy(page);
    const me = await json(await (await asRole('buyer')).get('/rentals/me'));
    expect(me.can_create).toBe(false);
    void qa;
  });

scenario({ ...base, id: 'BUYER-PUB-01', feature: 'Navigation: Public Profile', area: 'navigation', title: 'No dead "Public Profile" link', expected: 'A buyer is not offered a public-profile link, because buyers have no public profile and it would open "Profile not found"', severity: 'Low', url: '/profile/:id' },
  async ({ page }) => {
    await page.goto('/');
    await page.locator('.usermenu-btn').first().click();
    const menu = page.locator('.usermenu .dropdown');
    await expect(menu.getByRole('link', { name: 'Public Profile' })).toHaveCount(0);
    await expect(menu.locator('a[href^="/profile/"]')).toHaveCount(0);
    // the mobile drawer must not reintroduce it either
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.nav-burger').click();
    await expect(page.locator('.drawer').getByRole('link', { name: 'Public Profile' })).toHaveCount(0);
  });

scenario({ ...base, id: 'BUYER-ACC-04', feature: 'Account settings', title: 'Wording suits a buyer', expected: 'The account page does not tell a buyer that their profile "affects how many enquiries you get" or asks what areas they "specialise in"', severity: 'Informational', url: '/account/settings' },
  async ({ page }) => {
    await page.goto('/account/settings');
    await expectHealthy(page);
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/how many enquiries you get|what you specialise in/i);
  });
