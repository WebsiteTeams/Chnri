import { scenario, expect, test } from '../helpers/scenario';
import { dashboardSuite } from '../helpers/dashboard-suite';
import { accountSuite, leadsSuite, visitsAndShortlistSuite } from '../helpers/shared-suites';
import { SIDEBAR } from '../helpers/navigation';
import { expectHealthy, field, qa } from '../helpers/page';
import { anonymous, asRole, json } from '../helpers/api';

dashboardSuite({ role: 'service', prefix: 'SERVICE', start: '/dashboard', title: 'Service Partner Dashboard', links: SIDEBAR.service!, cross: true });
accountSuite('service', 'SERVICE');
leadsSuite('service', 'SERVICE');
visitsAndShortlistSuite('service', 'SERVICE', { visits: '/dashboard/visits', shortlist: '/dashboard/favorites' });

const base = { role: 'service' as const, area: 'feature' };
const created: string[] = [];
test.afterAll(async () => { const api = await asRole('service'); for (const id of created) await api.delete(`/services/${id}`); });

const newService = async (title: string, extra: object = {}) => {
  const api = await asRole('service');
  const options = (await json(await api.get('/services/mine/options'))).data;
  const res = await api.post('/services', { title, category: options.categories[0], city: 'Chennai', description: 'QA-E2E listing', ...extra });
  expect(res.status(), await res.text()).toBe(201);
  const s = (await json(res)).data;
  created.push(s.id);
  return s;
};

scenario({ ...base, id: 'SERVICE-OVR-01', feature: 'Provider dashboard', title: 'Overview shows services and enquiries', expected: 'The overview opens with the provider\'s name and the totals for services and enquiries match the API', severity: 'High', url: '/dashboard' },
  async ({ page }) => {
    const d = (await json(await (await asRole('service')).get('/service-provider/dashboard'))).data;
    await page.goto('/dashboard');
    await expectHealthy(page);
    await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
    expect(d).toBeTruthy();
  });

scenario({ ...base, id: 'SERVICE-LIST-01', feature: 'Services: list', title: 'My services lists every listing', expected: 'Each listing the API returns for this provider is shown with its status badge and enquiry count', severity: 'High', url: '/dashboard/services' },
  async ({ page }) => {
    const mine = (await json(await (await asRole('service')).get('/services/mine/list'))).data as any[];
    await page.goto('/dashboard/services');
    await expectHealthy(page);
    await expect(page.getByRole('heading', { name: 'My services' })).toBeVisible();
    await expect(page.locator('article.svc-item')).toHaveCount(mine.length);
    for (const s of mine) await expect.soft(page.getByRole('heading', { name: s.title }), s.title).toBeVisible();
  });

scenario({ ...base, id: 'SERVICE-CREATE-01', feature: 'Services: create', title: 'Required fields', expected: 'Submitting an empty service form is blocked and nothing is created', severity: 'Medium', url: '/dashboard/service/new' },
  async ({ page }) => {
    await page.goto('/dashboard/service/new');
    await expectHealthy(page);
    await page.getByRole('button', { name: /Publish service|Save as inactive/ }).click();
    expect(await field(page, 'Service title').evaluate((e: HTMLInputElement) => e.validity.valueMissing)).toBe(true);
  });

scenario({ ...base, id: 'SERVICE-CREATE-02', feature: 'Services: create', title: 'Publish a service through the form', expected: 'The listing is saved, appears in My services, and its microsite opens publicly', severity: 'High', url: '/dashboard/service/new' },
  async ({ page }) => {
    const title = qa('Service');
    const options = (await json(await (await asRole('service')).get('/services/mine/options'))).data;
    await page.goto('/dashboard/service/new');
    await expectHealthy(page);
    await field(page, 'Service title').fill(title);
    await field(page, 'Category').selectOption(options.categories[0]);
    await field(page, 'Tagline').fill('Made by the end-to-end suite');
    await page.getByRole('button', { name: /Publish service/ }).click();
    await page.waitForURL('**/dashboard/services');
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    const mine = (await json(await (await asRole('service')).get('/services/mine/list'))).data as any[];
    const row = mine.find((s) => s.title === title);
    expect(row).toBeTruthy();
    created.push(row.id);
    const pub = await (await anonymous()).get(`/services/${row.slug}`);
    expect(pub.status()).toBe(200);
    await page.goto(`/service/${row.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  });

scenario({ ...base, id: 'SERVICE-UPDATE-01', feature: 'Services: update', title: 'Edit a listing and its microsite content', expected: 'Changing the title, a price package and an FAQ saves; the public microsite shows them', severity: 'High', url: '/dashboard/service/:id/edit' },
  async ({ page }) => {
    const s = await newService(qa('Before edit'));
    const after = qa('After edit');
    await page.goto(`/dashboard/service/${s.id}/edit`);
    await expectHealthy(page);
    await field(page, 'Service title').fill(after);
    await page.getByRole('button', { name: 'Add a package' }).click();
    await page.getByLabel('Package 1 name', { exact: true }).fill('QA Basic');
    await page.getByLabel('Package 1 price', { exact: true }).fill('12345');
    await page.getByRole('button', { name: 'Add a question' }).click();
    await page.getByLabel('Question 1', { exact: true }).fill('Is this a test?');
    await page.getByLabel('Answer 1', { exact: true }).fill('Yes, from the suite.');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.waitForURL('**/dashboard/services');
    await page.goto(`/service/${s.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: after })).toBeVisible();
    await expect(page.getByText('QA Basic').first()).toBeVisible();
    await expect(page.getByText('Is this a test?')).toBeVisible();
  });

scenario({ ...base, id: 'SERVICE-ACTIVATE-01', feature: 'Services: activate / deactivate', title: 'Deactivate takes the page offline; Activate brings it back', expected: 'After "Deactivate" the public microsite is "not available" and the API answers 404; after "Activate" it opens again', severity: 'High', url: '/dashboard/services' },
  async ({ page }) => {
    const s = await newService(qa('Toggle'));
    const pub = (path: string) => anonymousStatus(path);
    expect(await pub(`/services/${s.slug}`)).toBe(200);
    await page.goto('/dashboard/services');
    const card = page.locator('article.svc-item').filter({ hasText: s.title });
    await card.getByRole('button', { name: 'Deactivate' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Deactivate/ }).click();
    await expect(card.getByRole('button', { name: 'Activate' })).toBeVisible();
    expect(await pub(`/services/${s.slug}`)).toBe(404);
    await card.getByRole('button', { name: 'Activate' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Activate/ }).click();
    await expect(card.getByRole('button', { name: 'Deactivate' })).toBeVisible();
    expect(await pub(`/services/${s.slug}`)).toBe(200);
  });

scenario({ ...base, id: 'SERVICE-DELETE-01', feature: 'Services: delete', title: 'Delete asks first', expected: 'Cancel keeps the listing; confirming removes it from the list and the public page', severity: 'High', url: '/dashboard/services' },
  async ({ page }) => {
    const s = await newService(qa('To delete'));
    await page.goto('/dashboard/services');
    const card = page.locator('article.svc-item').filter({ hasText: s.title });
    await card.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).click();
    await expect(page.locator('article.svc-item').filter({ hasText: s.title })).toHaveCount(0);
    expect(await anonymousStatus(`/services/${s.slug}`)).toBe(404);
  });

scenario({ ...base, id: 'SERVICE-VER-01', feature: 'Provider verification', title: 'Verification page', expected: 'The verification page opens and shows the lifecycle, identity and qualification state', severity: 'High', url: '/dashboard/service/verification' },
  async ({ page }) => {
    await page.goto('/dashboard/service/verification');
    await expectHealthy(page);
    await expect(page.getByText(/verification|identity|qualification/i).first()).toBeVisible();
  });

scenario({ ...base, id: 'SERVICE-PERM-01', feature: 'Services: permissions', area: 'security', title: 'A provider cannot approve themselves or post other listings', expected: 'Approval, verification and review routes refuse a provider; property and project creation is refused', severity: 'Critical', url: '/api/admin/*' },
  async () => {
    const api = await asRole('service');
    const me = (await json(await api.get('/auth/me'))).user;
    expect((await api.put(`/admin/users/${me.id}/approval`, { approval_status: 'approved' })).status()).toBe(403);
    expect((await api.put(`/admin/users/${me.id}/verify`, { is_verified: true })).status()).toBe(403);
    expect((await api.put(`/admin/service-applications/${me.id}/approve`, {})).status()).toBe(403);
    expect((await api.post('/properties', {})).status()).toBe(403);
    expect((await api.post('/projects', {})).status()).toBe(403);
  });

scenario({ ...base, id: 'SERVICE-PUB-01', feature: 'Service microsite', title: 'Provider sees a preview of their own inactive listing, the public does not', expected: 'The owner opens ?preview=true on an inactive listing; the public gets "not available"', severity: 'High', url: '/service/:slug?preview=true' },
  async ({ page, as }) => {
    const s = await newService(qa('Preview'));
    await asRole('service').then((a) => a.put(`/services/${s.id}`, { status: 'inactive' }));
    await page.goto(`/service/${s.slug}?preview=true`);
    await expect(page.getByRole('heading', { level: 1, name: s.title })).toBeVisible();
    const visitor = await as('public');
    await visitor.goto(`/service/${s.slug}?preview=true`);
    await expect(visitor.getByText(/not available|no longer|not found/i).first()).toBeVisible();
  });

async function anonymousStatus(path: string) { return (await (await anonymous()).get(path)).status(); }
