// Rental management roles. A rental role is not a portal role: it comes from
// being the owner of a rental organization, or an accepted team member with a
// staff role (server/src/services/rental/access.js). Each role is tested as
// its own signed-in person, on the same organization and property.
import { scenario, expect, test } from './scenario';
import { expectHealthy, pathOf, settle } from './page';
import { asRole, json, fixtures } from './api';
import { ROLES, authFile, type RoleKey } from './accounts';
import { RENTAL_SIDEBAR, type NavItem } from './navigation';

const PERMISSIONS: Record<string, string[]> = {
  'rental-owner': ['org.manage', 'members.manage', 'property.create', 'property.archive', 'property.edit', 'structure.edit', 'bed.status', 'bed.maintenance', 'pricing.view', 'activity.view', 'lead.view', 'lead.manage', 'booking.view', 'booking.manage', 'tenant.view', 'tenant.manage', 'tenant.documents', 'tenant.verify'],
  'rental-manager': ['property.edit', 'structure.edit', 'bed.status', 'bed.maintenance', 'pricing.view', 'activity.view', 'lead.view', 'lead.manage', 'booking.view', 'booking.manage', 'tenant.view', 'tenant.manage', 'tenant.documents', 'tenant.verify'],
  'rental-warden': ['bed.status', 'bed.maintenance', 'booking.view', 'tenant.view', 'tenant.manage'],
  'rental-accountant': ['pricing.view', 'activity.view', 'booking.view', 'tenant.view'],
  'rental-receptionist': ['pricing.view', 'lead.view', 'lead.manage', 'booking.view', 'booking.manage', 'tenant.view', 'tenant.manage', 'tenant.documents'],
  'rental-maintenance': ['bed.maintenance'],
  'rental-security': [],
};

interface Call { permission: string | null; method: 'GET' | 'POST' | 'PUT'; path: (f: any) => string; body?: unknown; label: string; /** empty or invalid body: the permitted role gets 422, never 403 */ probe?: boolean }
const CALLS: Call[] = [
  { permission: null, method: 'GET', label: 'organization summary', path: (f) => `/rentals/organizations/${f.orgId}/summary` },
  { permission: null, method: 'GET', label: 'property detail', path: (f) => `/rentals/properties/${f.propertyId}` },
  { permission: 'members.manage', method: 'GET', label: 'team list', path: (f) => `/rentals/organizations/${f.orgId}/members` },
  { permission: 'members.manage', method: 'POST', label: 'invite a team member', body: {}, probe: true, path: (f) => `/rentals/organizations/${f.orgId}/members` },
  { permission: 'org.manage', method: 'PUT', label: 'organization settings', body: { name: '' }, probe: true, path: (f) => `/rentals/organizations/${f.orgId}` },
  { permission: 'property.create', method: 'POST', label: 'create a property', body: {}, probe: true, path: (f) => `/rentals/organizations/${f.orgId}/properties` },
  { permission: 'property.edit', method: 'PUT', label: 'edit a property', body: { name: '' }, probe: true, path: (f) => `/rentals/properties/${f.propertyId}` },
  { permission: 'structure.edit', method: 'POST', label: 'add a floor', body: {}, probe: true, path: (f) => `/rentals/properties/${f.propertyId}/floors` },
  { permission: 'activity.view', method: 'GET', label: 'activity history', path: (f) => `/rentals/properties/${f.propertyId}/activity` },
  { permission: 'lead.view', method: 'GET', label: 'enquiries list', path: (f) => `/rentals/organizations/${f.orgId}/leads` },
  { permission: 'lead.manage', method: 'POST', label: 'add an enquiry', body: {}, probe: true, path: (f) => `/rentals/organizations/${f.orgId}/leads` },
  { permission: 'tenant.view', method: 'GET', label: 'tenants list', path: (f) => `/rentals/organizations/${f.orgId}/tenants` },
  { permission: 'tenant.manage', method: 'POST', label: 'add a tenant', body: {}, probe: true, path: (f) => `/rentals/organizations/${f.orgId}/tenants` },
  { permission: 'booking.view', method: 'GET', label: 'bookings list', path: (f) => `/rentals/organizations/${f.orgId}/bookings` },
  { permission: 'booking.manage', method: 'POST', label: 'create a booking', body: {}, probe: true, path: (f) => `/rentals/organizations/${f.orgId}/bookings` },
];

const UI_ROUTES: { path: string; permission: string | null }[] = [
  { path: '/rentals', permission: null },
  { path: '/rentals/properties', permission: null },
  { path: '/rentals/leads', permission: 'lead.view' },
  { path: '/rentals/tenants', permission: 'tenant.view' },
  { path: '/rentals/bookings', permission: 'booking.view' },
  { path: '/rentals/team', permission: 'members.manage' },
  { path: '/rentals/settings', permission: 'org.manage' },
];

export function rentalSuite(role: RoleKey, prefix: string) {
  const perms = PERMISSIONS[role];
  const info = ROLES[role];
  const links: NavItem[] = RENTAL_SIDEBAR[role];
  const base = { role, area: 'feature' };
  test.use({ storageState: authFile(role) });

  scenario({ ...base, id: `${prefix}-DASH-01`, feature: 'Rental dashboard', area: 'dashboard', title: 'Rental dashboard loads', expected: `/rentals opens the organization's dashboard for the ${info.label}, with content and no error`, severity: 'High', cross: role === 'rental-owner', url: '/rentals' },
    async ({ page }) => {
      await page.goto('/rentals');
      await expectHealthy(page);
      await expect(page.locator('aside.app-sidebar')).toBeVisible();
      await expect(page.getByText('QA Rental Organization').filter({ visible: true }).first()).toBeVisible();
    });

  scenario({ ...base, id: `${prefix}-DASH-02`, feature: 'Rental dashboard', area: 'dashboard', title: 'Sidebar shows exactly this role\'s links', expected: `The rental sidebar has ${links.length} links, only the ones this role's permissions allow`, severity: 'High', url: '/rentals' },
    async ({ page }) => {
      await page.goto('/rentals');
      await expectHealthy(page);
      await expect(page.locator('aside.app-sidebar nav a').first()).toBeVisible();
      const got = await page.locator('aside.app-sidebar nav[aria-label="Rental management"] a').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
      const rentalLinks = got.filter((h) => h!.startsWith('/rentals'));
      expect.soft(rentalLinks.filter((h) => !links.some((l) => l.to === h)), 'links this role should not see').toEqual([]);
      expect.soft(links.map((l) => l.to).filter((h) => !rentalLinks.includes(h)), 'links missing').toEqual([]);
    });

  links.forEach((link, i) => {
    scenario({ ...base, id: `${prefix}-NAV-0${i + 1}`, feature: `Navigation: ${link.label}`, area: 'navigation', title: 'Click, refresh and direct address', expected: `"${link.label}" opens ${link.to}, still there after refresh and a direct visit`, severity: 'High', url: link.to },
      async ({ page }) => {
        await page.goto('/rentals');
        await expectHealthy(page);
        if (link.to !== '/rentals') {
          await page.locator(`aside.app-sidebar nav a[href="${link.to}"]`).click();
          await page.waitForURL((u) => u.pathname === link.to);
          await expectHealthy(page);
          await expect(page.locator(`aside.app-sidebar nav a[href="${link.to}"]`)).toHaveClass(/active/);
          await page.goBack();
          await page.waitForURL((u) => u.pathname === '/rentals');
        }
        await page.goto(link.to);
        await expectHealthy(page);
        await page.reload();
        await expectHealthy(page);
        expect(pathOf(page)).toBe(link.to);
      });
  });

  scenario({ ...base, id: `${prefix}-PROP-01`, feature: 'Rental properties', title: 'Property list and detail', expected: 'The organization\'s property is listed and its detail page (rooms and beds) opens', severity: 'High', url: '/rentals/properties' },
    async ({ page }) => {
      const f = fixtures();
      await page.goto('/rentals/properties');
      await expectHealthy(page);
      await expect(page.getByText('QA Sunrise PG').filter({ visible: true }).first()).toBeVisible();
      await page.goto(`/rentals/properties/${f.propertyId}`);
      await expectHealthy(page);
      await expect(page.getByText('QA Sunrise PG').filter({ visible: true }).first()).toBeVisible();
    });

  scenario({ ...base, id: `${prefix}-PERM-UI`, feature: 'Rental access: pages', area: 'security', title: 'Pages beyond this role\'s permissions turn the person away', expected: 'Team, settings, enquiries, tenants and bookings open only with the matching permission; otherwise the page is not shown', severity: 'High', url: '/rentals/*' },
    async ({ page }) => {
      const wrong: string[] = [];
      for (const r of UI_ROUTES) {
        const may = r.permission === null || perms.includes(r.permission);
        await page.goto(r.path);
        await settle(page).catch(() => {});
        await page.waitForTimeout(200);
        const stayed = pathOf(page) === r.path;
        if (may && !stayed) wrong.push(`${r.path}: should open, ended on ${pathOf(page)}`);
        if (!may && stayed) {
          const refusal = await page.getByText(/not allow|no access|permission|not available|don.t have/i).count();
          if (!refusal) wrong.push(`${r.path}: should be refused but its page opened`);
        }
      }
      expect(wrong, wrong.join('\n')).toEqual([]);
    });

  scenario({ ...base, id: `${prefix}-PERM-API`, feature: 'Rental access: API', area: 'security', title: `${CALLS.length} rental endpoints called directly`, expected: 'With the permission the call is not refused (success or a validation message); without it the server answers 403', severity: 'Critical', url: '/api/rentals/*' },
    async () => {
      const f = fixtures();
      const api = await asRole(role);
      const wrong: string[] = [];
      for (const c of CALLS) {
        const res = c.method === 'GET' ? await api.get(c.path(f)) : c.method === 'POST' ? await api.post(c.path(f), c.body) : await api.put(c.path(f), c.body);
        const s = res.status();
        const may = c.permission === null || perms.includes(c.permission);
        if (may && (s === 403 || s === 404 || s === 401)) wrong.push(`${c.label}: permitted but answered ${s}`);
        if (!may && s !== 403) wrong.push(`${c.label} (needs ${c.permission}): should be 403, answered ${s}`);
        if (s >= 500) wrong.push(`${c.label}: server error ${s}`);
      }
      expect(wrong, wrong.join('\n')).toEqual([]);
    });

  scenario({ ...base, id: `${prefix}-ISO-01`, feature: 'Rental data isolation', area: 'security', title: 'Another organization is invisible', expected: 'Another organization and its property answer 404 for reading and writing, and never appear in this role\'s own data', severity: 'Critical', url: '/api/rentals/*' },
    async () => {
      const f = fixtures();
      const api = await asRole(role);
      const other = [
        await api.get(`/rentals/organizations/${f.otherOrgId}/summary`),
        await api.get(`/rentals/properties/${f.otherPropertyId}`),
        await api.get(`/rentals/organizations/${f.otherOrgId}/tenants`),
        await api.put(`/rentals/properties/${f.otherPropertyId}`, { name: 'QA hijack' }),
        await api.post(`/rentals/organizations/${f.otherOrgId}/properties`, { name: 'QA hijack', type: 'pg', address: { locality: 'x', city: 'y' } }),
      ];
      for (const [i, r] of other.entries()) expect.soft([404, 403], `call ${i + 1} answered ${r.status()}`).toContain(r.status());
      const mine = JSON.stringify(await json(await api.get('/rentals/me')));
      expect(mine).not.toContain(f.otherOrgId);
      expect(mine).not.toContain('QA Other Organization');
    });

  scenario({ ...base, id: `${prefix}-PRIV-01`, feature: 'Rental data visibility', area: 'security', title: 'Prices are shown only to roles that may see them', expected: perms.includes('pricing.view') ? 'The room board includes rent and deposit' : 'The room board hides rent and deposit', severity: 'High', url: '/api/rentals/properties/:id/board' },
    async () => {
      const f = fixtures();
      const res = await (await asRole(role)).get(`/rentals/properties/${f.propertyId}/board`);
      expect(res.status()).toBe(200);
      const text = await res.text();
      if (perms.includes('pricing.view')) expect(text).toMatch(/"rent":\s*7000/);
      else { expect(text).not.toMatch(/"rent"/); expect(text).not.toMatch(/"deposit"/); }
    });
}
