// Feature tests that several roles share. Each call registers scenarios under
// the calling role, so every role's report lists its own results.
import { scenario, expect, test } from './scenario';
import { expectHealthy, field, pathOf, qa, settle } from './page';
import { asRole, anonymous, json, Api } from './api';
import type { RoleKey } from './accounts';
import type { Page } from '@playwright/test';

/* ------------------------------------------------------------ properties */

/** Fills the seven-step posting form with valid values and submits it. Returns the new listing's id. */
export async function postPropertyThroughForm(page: Page, title: string, declared = true): Promise<string> {
  await page.goto('/dashboard/property/new');
  await expectHealthy(page);
  await page.getByLabel('Listing title').fill(title);
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByLabel('Built-up area').fill('1250');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByRole('group', { name: 'City' }).getByRole('button', { name: 'Chennai', exact: true }).click();
  await page.getByLabel('Locality / area').fill('Adyar');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByLabel(/Expected (selling price|monthly rent)/).fill('8500000');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByRole('button', { name: /^Continue/ }).click(); // photos (optional)
  await page.getByRole('button', { name: /^Continue/ }).click(); // documents (optional)
  if (declared) await page.getByRole('checkbox', { name: /I declare that these details are correct/ }).check();
  await page.getByRole('button', { name: /Submit Property for Verification|Publish listing/ }).click();
  await page.waitForURL(/\/dashboard\/property\/[0-9a-f]{24}\/status/, { timeout: 30_000 });
  return page.url().match(/property\/([0-9a-f]{24})\//)![1];
}

export function listerSuite(role: RoleKey, prefix: string, opts: { reviewed?: boolean } = {}) {
  const base = { role, area: 'feature' };
  const reviewed = opts.reviewed !== false; // admin's own listings are published at once, not sent for review
  const created: string[] = [];
  test.afterAll(async () => { const api = await asRole(role); for (const id of created) await api.delete(`/properties/${id}`); });

  scenario({ ...base, id: `${prefix}-PROP-01`, feature: 'Properties: list', title: 'My properties shows this account\'s listings', expected: 'Every listing the API returns for this account has a card; the count in the heading matches', severity: 'High', url: '/dashboard/properties' },
    async ({ page }) => {
      const mine = (await json(await (await asRole(role)).get('/properties/mine/list'))).data as any[];
      await page.goto('/dashboard/properties');
      await expectHealthy(page);
      await expect(page.getByRole('heading', { name: 'My properties' })).toBeVisible();
      if (!mine.length) { await expect(page.getByText("You haven't posted a property yet")).toBeVisible(); return; }
      await expect(page.locator('p.muted.small').filter({ hasText: /listings?$/ }).first()).toContainText(String(mine.length));
      await expect(page.locator('article.owner-card')).toHaveCount(mine.length);
    });

  scenario({ ...base, id: `${prefix}-PROP-02`, feature: 'Properties: create', title: 'Posting form blocks a missing title', expected: 'Continuing from step 1 with no title shows "Title should be at least 8 characters" and stays on step 1', severity: 'Medium', url: '/dashboard/property/new' },
    async ({ page }) => {
      await page.goto('/dashboard/property/new');
      await expectHealthy(page);
      await page.getByRole('button', { name: /^Continue/ }).click();
      await expect(page.getByText('Title should be at least 8 characters')).toBeVisible();
      await expect(page.getByText(/Step 1 of 7/)).toBeVisible();
    });

  scenario({ ...base, id: `${prefix}-PROP-03`, feature: 'Properties: create', title: 'Posting form needs the declaration', expected: 'Submitting without the owner declaration is refused with a message and nothing is saved', severity: 'Medium', url: '/dashboard/property/new' },
    async ({ page }) => {
      test.skip(!reviewed, 'An administrator\'s own listing needs no owner declaration');
      const title = qa('no declaration');
      await page.goto('/dashboard/property/new');
      await page.getByLabel('Listing title').fill(title);
      for (const step of [1, 2, 3, 4, 5]) {
        if (step === 1) await page.getByRole('button', { name: /^Continue/ }).click(), await page.getByLabel('Built-up area').fill('900');
        if (step === 2) await page.getByRole('button', { name: /^Continue/ }).click(), await page.getByRole('group', { name: 'City' }).getByRole('button', { name: 'Chennai', exact: true }).click(), await page.getByLabel('Locality / area').fill('Adyar');
        if (step === 3) await page.getByRole('button', { name: /^Continue/ }).click(), await page.getByLabel(/Expected (selling price|monthly rent)/).fill('5000000');
        if (step >= 4) await page.getByRole('button', { name: /^Continue/ }).click();
      }
      await page.getByRole('button', { name: /^Continue/ }).click();
      await page.getByRole('button', { name: /Submit Property for Verification/ }).click();
      // the same words also appear in a pop-up: the one that must be there is beside the field
      await expect(page.locator('p.err-text', { hasText: 'Confirm the declaration to submit' })).toBeVisible();
      const mine = JSON.stringify(await json(await (await asRole(role)).get('/properties/mine/list')));
      expect(mine).not.toContain(title);
    });

  scenario({ ...base, id: `${prefix}-PROP-04`, feature: 'Properties: create', title: 'Post a property through the form', expected: reviewed ? 'The listing is saved as "under verification", appears in My properties, and the public cannot see it yet' : 'The listing is saved and appears in My properties', severity: 'High', url: '/dashboard/property/new' },
    async ({ page }) => {
      const title = qa('Posted listing');
      const id = await postPropertyThroughForm(page, title, reviewed);
      created.push(id);
      const mine = (await json(await (await asRole(role)).get('/properties/mine/list'))).data as any[];
      const row = mine.find((p) => p.id === id);
      expect(row, 'the new listing is in the account\'s list').toBeTruthy();
      expect(row.title).toBe(title);
      if (reviewed) {
        expect(row.status).toBe('pending');
        expect((await (await anonymous()).get(`/properties/${id}`)).status()).toBe(404);
      }
      await page.goto('/dashboard/properties');
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
    });

  scenario({ ...base, id: `${prefix}-PROP-05`, feature: 'Properties: update', title: 'Edit a listing', expected: 'Changing the title and saving updates the listing; the new title is shown in the list', severity: 'High', url: '/dashboard/property/:id/edit' },
    async ({ page }) => {
      const api = await asRole(role);
      const made = await api.post('/properties', { title: qa('Before edit'), purpose: 'sale', property_type: 'apartment', price: 7000000, locality: 'Adyar', city: 'Chennai', built_up_area: 1000, owner_info: { declared: true } });
      expect(made.status(), await made.text()).toBe(201);
      const id = (await json(made)).data.id;
      created.push(id);
      const after = qa('After edit');
      await page.goto(`/dashboard/property/${id}/edit`);
      await expectHealthy(page);
      await page.getByLabel('Listing title').fill(after);
      await page.getByRole('button', { name: /Save changes|Submit Property for Verification/ }).click();
      await page.waitForURL(/\/status/);
      const mine = (await json(await api.get('/properties/mine/list'))).data as any[];
      expect(mine.find((p) => p.id === id).title).toBe(after);
    });

  scenario({ ...base, id: `${prefix}-PROP-06`, feature: 'Properties: delete', title: 'Delete asks first, Cancel keeps it, Confirm removes it', expected: 'Cancel leaves the listing; "Delete permanently" removes it from the list and the API', severity: 'High', url: '/dashboard/properties' },
    async ({ page }) => {
      const api = await asRole(role);
      const made = await api.post('/properties', { title: qa('To delete'), purpose: 'sale', property_type: 'apartment', price: 6000000, locality: 'Adyar', city: 'Chennai', built_up_area: 800, owner_info: { declared: true } });
      expect(made.status()).toBe(201);
      const p = (await json(made)).data;
      await page.goto('/dashboard/properties');
      await page.getByRole('button', { name: `Delete ${p.title}` }).click();
      await expect(page.getByRole('heading', { name: 'Delete this listing?' })).toBeVisible();
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('heading', { name: p.title })).toBeVisible();
      await page.getByRole('button', { name: `Delete ${p.title}` }).click();
      await page.getByRole('button', { name: 'Delete permanently' }).click();
      await expect(page.getByRole('heading', { name: p.title })).toHaveCount(0);
      const mine = JSON.stringify(await json(await api.get('/properties/mine/list')));
      expect(mine).not.toContain(p.id);
    });

  scenario({ ...base, id: `${prefix}-PROP-07`, feature: 'Properties: permissions', area: 'security', title: 'Cannot approve, feature or publish through the request', expected: 'Sending status, verified, featured, elite or reviewer fields when saving a listing is ignored; the listing stays under verification', severity: 'Critical', url: '/api/properties' },
    async () => {
      test.skip(!reviewed, 'An administrator may legitimately set these');
      const api = await asRole(role);
      const made = await api.post('/properties', { title: qa('Tamper'), purpose: 'sale', property_type: 'apartment', price: 5000000, locality: 'Adyar', city: 'Chennai', built_up_area: 900, owner_info: { declared: true }, status: 'active', is_verified: true, is_featured: true, is_elite: true, isElite: true, verification: { status: 'approved' }, reviewed_by: 'x' });
      expect(made.status(), await made.text()).toBe(201);
      const p = (await json(made)).data;
      created.push(p.id);
      const upd = await api.put(`/properties/${p.id}`, { status: 'active', is_verified: true, is_featured: true, isElite: true, availability: 'sold' });
      expect([200, 403, 422]).toContain(upd.status());
      const now = (await json(await api.get(`/properties/${p.id}/manage`))).data;
      expect.soft(now.status).toBe('pending');
      expect.soft(now.is_verified).toBeFalsy();
      expect.soft(now.is_featured).toBeFalsy();
      expect((await (await anonymous()).get(`/properties/${p.id}`)).status()).toBe(404);
    });

  scenario({ ...base, id: `${prefix}-PROP-08`, feature: 'Properties: bulk import', title: 'Bulk import page', expected: 'The import page opens with an upload control; the history page opens', severity: 'Medium', url: '/dashboard/property/import' },
    async ({ page }) => {
      await page.goto('/dashboard/property/import');
      await expectHealthy(page);
      await expect(page.locator('input[type="file"]').first()).toBeAttached();
      await page.goto('/dashboard/property/imports');
      await expectHealthy(page);
    });
}

/* --------------------------------------------------------------- account */

export function accountSuite(role: RoleKey, prefix: string, path = '/dashboard/profile') {
  const base = { role, feature: 'Account settings', area: 'feature', url: path };
  scenario({ ...base, id: `${prefix}-ACC-01`, title: 'Account page shows the person\'s details', expected: 'Name, role and email are shown, and the profile completion bar is present', severity: 'Medium' },
    async ({ page }) => {
      const me = (await json(await (await asRole(role)).get('/auth/me'))).user;
      await page.goto(path);
      await expectHealthy(page);
      await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
      await expect(page.getByText(me.email).first()).toBeVisible();
      await expect(page.getByText('Profile completion')).toBeVisible();
    });

  scenario({ ...base, id: `${prefix}-ACC-02`, title: 'Update the profile', expected: 'Changing "About" and saving shows "Profile updated" and the new text is still there after a reload; the API agrees', severity: 'High' },
    async ({ page }) => {
      const api = await asRole(role);
      const before = (await json(await api.get('/auth/me'))).user.about || '';
      const text = qa('about me');
      await page.goto(path);
      await expectHealthy(page);
      await field(page, 'About').fill(text);
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText('Profile updated')).toBeVisible();
      await page.reload();
      await expect(field(page, 'About')).toHaveValue(text);
      expect((await json(await api.get('/auth/me'))).user.about).toBe(text);
      await api.put('/auth/profile', { name: (await json(await api.get('/auth/me'))).user.name, phone: (await json(await api.get('/auth/me'))).user.phone, about: before });
    });

  scenario({ ...base, id: `${prefix}-ACC-03`, title: 'Profile validation', expected: 'A mobile number that is not 10 digits is refused with a message and nothing changes', severity: 'Medium' },
    async ({ page }) => {
      const api = await asRole(role);
      const me = (await json(await api.get('/auth/me'))).user;
      await page.goto(path);
      await expectHealthy(page);
      await field(page, /Mobile number/).fill('12345');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.locator('.alert-err, .field .err').first()).toBeVisible();
      expect((await json(await api.get('/auth/me'))).user.phone).toBe(me.phone);
    });
}

/* -------------------------------------------------------- leads, visits, shortlist */

export function leadsSuite(role: RoleKey, prefix: string, path = '/dashboard/leads') {
  const base = { role, area: 'feature' };
  scenario({ ...base, id: `${prefix}-LEAD-01`, feature: 'Leads', title: 'Leads page lists this account\'s enquiries', expected: 'The page loads; a lead the API returns for this account is shown by name', severity: 'High', url: path },
    async ({ page }) => {
      const leads = (await json(await (await asRole(role)).get('/leads/mine?limit=50'))).data as any[];
      await page.goto(path);
      await expectHealthy(page);
      await expect(page.getByRole('heading', { name: /Leads/ }).first()).toBeVisible();
      if (!leads.length) { await expect(page.getByText(/No leads yet|No enquiries/i).first()).toBeVisible(); return; }
      await expect(page.getByText(leads[0].name).first()).toBeVisible();
    });

  scenario({ ...base, id: `${prefix}-LEAD-02`, feature: 'Leads', title: 'Move a lead through its stages', expected: 'Changing a lead\'s stage through the API is saved and shows in the list; another account cannot change it', severity: 'Medium', url: '/api/leads/:id/stage' },
    async () => {
      const api = await asRole(role);
      const leads = (await json(await api.get('/leads/mine?limit=50'))).data as any[];
      // a booked lead is closed for stage changes (409)
      const lead = leads.find((l) => l.status !== 'booked');
      test.skip(!lead, 'This account has no open lead to move');
      // stages: server/src/routes/lead.routes.js STAGE_VALUES
      const next = lead.status === 'contacted' ? 'nurturing' : 'contacted';
      const res = await api.patch(`/leads/${lead.id}/stage`, { status: next });
      expect(res.status(), await res.text()).toBe(200);
      expect((await json(await api.get(`/leads/${lead.id}`))).data.status).toBe(next);
      const mine = (await json(await api.get('/leads/mine?limit=50'))).data as any[];
      expect(mine.find((l) => l.id === lead.id).status).toBe(next);
      const stranger = await asRole(role === 'buyer' ? 'owner' : 'buyer');
      expect((await stranger.patch(`/leads/${lead.id}/stage`, { status: 'lost' })).status()).toBe(403);
      expect((await json(await api.get(`/leads/${lead.id}`))).data.status).toBe(next);
      await api.patch(`/leads/${lead.id}/stage`, { status: lead.status });
    });
}

export function visitsAndShortlistSuite(role: RoleKey, prefix: string, paths: { visits: string; shortlist: string }) {
  const base = { role, area: 'feature' };
  scenario({ ...base, id: `${prefix}-VISIT-01`, feature: 'Site visits', title: 'Site visits page', expected: 'The page opens with its heading and either visits or an empty message', severity: 'Medium', url: paths.visits },
    async ({ page }) => {
      await page.goto(paths.visits);
      await expectHealthy(page);
      await expect(page.getByRole('heading', { name: /site visits/i }).first()).toBeVisible();
    });

  scenario({ ...base, id: `${prefix}-FAV-01`, feature: 'Shortlist', title: 'Add to and remove from the shortlist', expected: 'A shortlisted property appears on the Shortlist page and disappears when removed', severity: 'Medium', url: paths.shortlist },
    async ({ page }) => {
      const api = await asRole(role);
      const props = (await json(await (await anonymous()).get('/properties?limit=3'))).data as any[];
      const target = props[2];
      const before = (await json(await api.post(`/properties/${target.id}/favorite`, {}))).is_favorite;
      if (before === false) await api.post(`/properties/${target.id}/favorite`, {}); // toggled off: switch back on
      await page.goto(paths.shortlist);
      await expectHealthy(page);
      await expect(page.getByText(target.title).first()).toBeVisible();
      await api.post(`/properties/${target.id}/favorite`, {});
      await page.reload();
      await expect(page.getByText(target.title)).toHaveCount(0);
    });
}

export { Api, pathOf, settle };
