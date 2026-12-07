// Role-based access control in the browser: for each role, every protected
// address is opened directly. Allowed ones must render; the others must turn
// the person away. Frontend hiding is not a security boundary, so the same
// roles are checked against the API in rbac-api.spec.ts.
import { scenario, expect } from '../helpers/scenario';
import { expectHealthy, pathOf, settle } from '../helpers/page';
import type { RoleKey } from '../helpers/accounts';

type R = RoleKey;
const SHELL: R[] = ['owner', 'agent', 'builder', 'service', 'admin'];
const LISTERS: R[] = ['owner', 'agent', 'builder', 'admin'];

interface Route { path: string; allowed: R[]; /** where an employee is carried to, if the route is a dashboard one */ staff?: string }
const ROUTES: Route[] = [
  { path: '/dashboard', allowed: SHELL, staff: '/staff' },
  { path: '/dashboard/properties', allowed: SHELL, staff: '/staff/properties' },
  { path: '/dashboard/microsites', allowed: SHELL },
  { path: '/dashboard/leads', allowed: SHELL },
  { path: '/dashboard/visits', allowed: SHELL },
  { path: '/dashboard/favorites', allowed: SHELL },
  { path: '/dashboard/profile', allowed: SHELL },
  { path: '/dashboard/property/new', allowed: LISTERS },
  { path: '/dashboard/property/import', allowed: LISTERS },
  { path: '/dashboard/property/imports', allowed: LISTERS },
  { path: '/dashboard/bank-auctions', allowed: ['owner', 'agent', 'builder', 'service'] },
  { path: '/dashboard/bank-auction/new', allowed: ['owner', 'agent', 'builder', 'service'] },
  { path: '/dashboard/admin/bank-auctions', allowed: ['admin'], staff: '/staff/bank-auctions' },
  { path: '/dashboard/admin/subscriptions', allowed: ['admin'], staff: '/staff/subscriptions' },
  { path: '/dashboard/projects', allowed: ['builder', 'admin'] },
  { path: '/dashboard/project/new', allowed: ['builder', 'admin'] },
  { path: '/dashboard/services', allowed: ['service', 'admin'] },
  { path: '/dashboard/service/new', allowed: ['service', 'admin'] },
  { path: '/dashboard/agent/verification', allowed: ['agent'] },
  { path: '/dashboard/builder/verification', allowed: ['builder'] },
  { path: '/dashboard/service/verification', allowed: ['service'] },
  { path: '/dashboard/admin', allowed: ['admin'], staff: '/staff' },
  { path: '/dashboard/admin/employees', allowed: ['admin'] },
  { path: '/dashboard/admin/home-page', allowed: ['admin'] },
  { path: '/dashboard/admin/users', allowed: ['admin'], staff: '/staff/users' },
  { path: '/dashboard/admin/properties', allowed: ['admin'], staff: '/staff/properties' },
  { path: '/dashboard/admin/projects', allowed: ['admin'], staff: '/staff/projects' },
  { path: '/dashboard/admin/services', allowed: ['admin'] },
  { path: '/dashboard/admin/leads', allowed: ['admin'], staff: '/staff/leads' },
  { path: '/dashboard/admin/microsites', allowed: ['admin'] },
  { path: '/dashboard/admin/agents', allowed: ['admin'], staff: '/staff/agents' },
  { path: '/dashboard/admin/builders', allowed: ['admin'], staff: '/staff/builders' },
  { path: '/dashboard/admin/service-providers', allowed: ['admin'], staff: '/staff/service-providers' },
  { path: '/dashboard/admin/audit-log', allowed: ['admin'], staff: '/staff/audit-log' },
  { path: '/staff', allowed: ['employee'] },
  { path: '/staff/users', allowed: ['employee'] },
  { path: '/staff/leads', allowed: ['employee'] },
  { path: '/account/enquiries', allowed: ['buyer', 'owner', 'agent', 'builder', 'service', 'admin', 'employee'] },
  { path: '/account/shortlist', allowed: ['buyer', 'owner', 'agent', 'builder', 'service', 'admin', 'employee'] },
  { path: '/account/settings', allowed: ['buyer', 'owner', 'agent', 'builder', 'service', 'admin', 'employee'] },
  { path: '/rentals', allowed: ['buyer', 'owner', 'agent', 'builder', 'service', 'admin'] },
];

const ROLES_UNDER_TEST: R[] = ['public', 'buyer', 'owner', 'agent', 'builder', 'service', 'admin', 'employee'];

for (const role of ROLES_UNDER_TEST) {
  scenario({
    id: `RBAC-UI-${role.toUpperCase()}`, role, feature: 'Access control: pages', area: 'security', severity: 'Critical',
    title: `Every protected address, opened directly as ${role === 'public' ? 'a visitor' : role}`,
    expected: 'Pages this role may use open; every other protected page turns the person away (sign-in page, home, or their own dashboard)',
    url: 'all protected routes',
  }, async ({ as }) => {
    test_timeout();
    const page = await as(role);
    const wrong: string[] = [];
    for (const r of ROUTES) {
      const mayOpen = r.allowed.includes(role);
      await page.goto(r.path, { waitUntil: 'domcontentloaded' });
      await settle(page).catch(() => {});
      await page.waitForTimeout(150);
      const at = pathOf(page);
      if (role === 'employee' && r.staff !== undefined && r.path.startsWith('/dashboard')) {
        if (!at.startsWith('/staff')) wrong.push(`${r.path}: employee should be carried into the Staff Portal, ended on ${at}`);
        continue;
      }
      if (mayOpen) {
        if (at !== r.path) { wrong.push(`${r.path}: should open, ended on ${at}`); continue; }
        const failed = await page.getByText('This page has been sold').count() + await page.getByRole('alert').filter({ hasText: /could not load/i }).count();
        if (failed) wrong.push(`${r.path}: opened but shows an error`);
      } else {
        const sidebar = await page.locator('aside.app-sidebar').count();
        const stayed = at === r.path;
        const sawForm = stayed && (await page.locator('form').count()) > 0;
        if (stayed && (sidebar || sawForm)) wrong.push(`${r.path}: should be refused but its page opened`);
      }
    }
    expect(wrong, wrong.join('\n')).toEqual([]);
  });
}

function test_timeout() { /* each scenario below sets its own timeout through the config; kept for clarity */ }

scenario({
  id: 'RBAC-UI-ADMIN-DETAIL', role: 'admin', feature: 'Access control: pages', area: 'security', severity: 'Medium',
  title: 'Admin pages with an id open for admin and refuse everyone else',
  expected: 'A user detail page opens for admin and not for an owner',
  url: '/dashboard/admin/users/:id',
}, async ({ as }) => {
  const admin = await as('admin');
  await admin.goto('/dashboard/admin/users');
  await expectHealthy(admin);
  const href = await admin.locator('main a[href*="/dashboard/admin/users/"]').first().getAttribute('href');
  expect(href).toBeTruthy();
  const owner = await as('owner');
  await owner.goto(href!);
  await settle(owner);
  expect(pathOf(owner)).not.toBe(href);
});
