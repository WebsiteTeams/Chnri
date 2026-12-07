import { scenario, expect, test } from '../helpers/scenario';
import { dashboardSuite } from '../helpers/dashboard-suite';
import { accountSuite, leadsSuite, listerSuite, visitsAndShortlistSuite } from '../helpers/shared-suites';
import { SIDEBAR } from '../helpers/navigation';
import { expectHealthy } from '../helpers/page';
import { asRole, json } from '../helpers/api';

dashboardSuite({ role: 'owner', prefix: 'OWNER', start: '/dashboard', title: 'Owner Dashboard', links: SIDEBAR.owner!, cross: true });
accountSuite('owner', 'OWNER');
listerSuite('owner', 'OWNER');
leadsSuite('owner', 'OWNER');
visitsAndShortlistSuite('owner', 'OWNER', { visits: '/dashboard/visits', shortlist: '/dashboard/favorites' });

const base = { role: 'owner' as const, area: 'feature' };

scenario({ ...base, id: 'OWNER-OVR-01', feature: 'Dashboard data', title: 'Overview shows the account\'s figures', expected: 'Total listings, views, enquiries and shortlisted are shown, and the listing figure equals the API', severity: 'Medium', url: '/dashboard' },
  async ({ page }) => {
    const stats = (await json(await (await asRole('owner')).get('/stats/dashboard'))).data;
    await page.goto('/dashboard');
    await expectHealthy(page);
    for (const label of ['Total listings', 'Total views', 'Enquiries', 'Shortlisted']) await expect.soft(page.getByText(label, { exact: true }).first(), label).toBeVisible();
    await expect(page.locator('.kpi, .stat, .card').filter({ hasText: 'Total listings' }).first()).toContainText(String(stats.listings));
  });

scenario({ ...base, id: 'OWNER-MICRO-01', feature: 'Microsites', title: 'Microsites list and template chooser', expected: 'My microsites opens (a list or an empty message); "new microsite" opens the template chooser', severity: 'Medium', url: '/dashboard/microsites' },
  async ({ page }) => {
    await page.goto('/dashboard/microsites');
    await expectHealthy(page);
    await expect(page.getByRole('heading', { name: 'My microsites' })).toBeVisible();
    await page.goto('/dashboard/microsites/new');
    await expectHealthy(page);
  });

scenario({ ...base, id: 'OWNER-MICRO-02', feature: 'Microsites', title: 'Published microsite of an own property opens publicly', expected: 'A microsite the API lists as published opens at /site/:slug', severity: 'Medium', url: '/site/:slug' },
  async ({ page }) => {
    const mine = (await json(await (await asRole('owner')).get('/microsites/mine'))).data as any[];
    const published = mine.find((m) => m.status === 'published');
    test.skip(!published, 'The owner has no published microsite');
    await page.goto(`/site/${published.slug}`);
    await expectHealthy(page);
  });

scenario({ ...base, id: 'OWNER-RENT-01', feature: 'Rental management', title: 'Rental management entry', expected: 'The Rental Management link opens a page offering to create an organization (this owner has none)', severity: 'Medium', url: '/rentals' },
  async ({ page }) => {
    await page.goto('/rentals');
    await expectHealthy(page);
    const me = await json(await (await asRole('owner')).get('/rentals/me'));
    expect(me.can_create).toBe(true);
    await expect(page.getByRole('button', { name: /Create|Set up|Start/i }).or(page.getByRole('link', { name: /Create|Set up|Start/i })).first()).toBeVisible();
  });

scenario({ ...base, id: 'OWNER-UNIT-01', feature: 'Properties: units', title: 'Units page of an apartment', expected: 'The units page for an own apartment listing opens', severity: 'Low', url: '/dashboard/property/:id/units' },
  async ({ page }) => {
    const mine = (await json(await (await asRole('owner')).get('/properties/mine/list'))).data as any[];
    const apt = mine.find((p) => p.property_type === 'apartment');
    test.skip(!apt, 'No apartment listing');
    await page.goto(`/dashboard/property/${apt.id}/units`);
    await expectHealthy(page);
  });

scenario({ ...base, id: 'OWNER-STATUS-01', feature: 'Properties: verification status', title: 'Verification status page', expected: 'The status page of an own listing opens and names its verification state', severity: 'Medium', url: '/dashboard/property/:id/status' },
  async ({ page }) => {
    const mine = (await json(await (await asRole('owner')).get('/properties/mine/list'))).data as any[];
    await page.goto(`/dashboard/property/${mine[0].id}/status`);
    await expectHealthy(page);
    await expect(page.getByText(/verification|approved|published|under review/i).first()).toBeVisible();
  });
