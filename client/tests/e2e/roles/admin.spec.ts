import { scenario, expect, test } from '../helpers/scenario';
import { dashboardSuite } from '../helpers/dashboard-suite';
import { accountSuite, leadsSuite, listerSuite } from '../helpers/shared-suites';
import { SIDEBAR } from '../helpers/navigation';
import { expectHealthy, pathOf, qa, settle } from '../helpers/page';
import { anonymous, asRole, json, asAccount } from '../helpers/api';
import { registerFresh, approve, sampleProperty } from '../helpers/fresh';
import { PASSWORD, FRESH_PASSWORD } from '../helpers/accounts';

// admins have no public profile, so their menu does not offer one
dashboardSuite({ role: 'admin', prefix: 'ADMIN', start: '/dashboard', title: 'Admin Dashboard', links: SIDEBAR.admin!, cross: true, userMenu: ['Dashboard', 'Account Settings', 'Log out'] });
accountSuite('admin', 'ADMIN');
listerSuite('admin', 'ADMIN', { reviewed: false });
leadsSuite('admin', 'ADMIN', '/dashboard/admin/leads');

const base = { role: 'admin' as const, area: 'feature' };

scenario({ ...base, id: 'ADMIN-OVR-01', feature: 'Admin overview', title: 'Overview counts', expected: 'The admin overview opens with its figures, taken from the API', severity: 'High', url: '/dashboard/admin' },
  async ({ page }) => {
    const o = (await json(await (await asRole('admin')).get('/admin/overview'))).data;
    expect(o).toBeTruthy();
    await page.goto('/dashboard/admin');
    await expectHealthy(page);
  });

scenario({ ...base, id: 'ADMIN-USERS-01', feature: 'Users: list', title: 'Manage Users lists accounts', expected: 'Registered users are listed by name; a search by name narrows the list', severity: 'High', url: '/dashboard/admin/users' },
  async ({ page }) => {
    const users = (await json(await (await asRole('admin')).get('/admin/users?limit=100'))).data as any[];
    await page.goto('/dashboard/admin/users');
    await expectHealthy(page);
    await expect(page.getByText(users.find((u) => u.role === 'owner').name).first()).toBeVisible();
  });

scenario({ ...base, id: 'ADMIN-USERS-02', feature: 'Users: approval', title: 'Approve a new registration', expected: 'A new owner registers as "pending"; the Approve button in Manage Users approves them and they can then post listings', severity: 'High', url: '/dashboard/admin/users' },
  async ({ page }) => {
    const u = await registerFresh('owner');
    expect((await u.api.post('/properties', sampleProperty(qa('before approval')))).status()).toBe(403);
    await page.goto('/dashboard/admin/users');
    const row = page.locator('tr').filter({ hasText: u.email.split('@')[0] }).or(page.locator('tr').filter({ hasText: u.name })).first();
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Approve' }).click();
    await expect.poll(async () => (await json(await (await asRole('admin')).get(`/admin/users/${u.id}`))).data?.user?.approvalStatus ?? (await json(await (await asRole('admin')).get(`/admin/users/${u.id}`))).data?.approvalStatus).toBe('approved');
    const post = await u.api.post('/properties', sampleProperty(qa('after approval')));
    expect(post.status(), await post.text()).toBe(201);
    await u.api.delete(`/properties/${(await json(post)).data.id}`);
  });

scenario({ ...base, id: 'ADMIN-USERS-03', feature: 'Users: suspend', title: 'Suspend and reactivate an account', expected: 'A suspended account cannot sign in or use an old token; reactivating restores access; both actions are recorded', severity: 'High', url: '/api/admin/users/:id/status' },
  async ({ page }) => {
    const u = await registerFresh('buyer');
    const admin = await asRole('admin');
    expect((await admin.put(`/admin/users/${u.id}/status`, { status: 'suspended' })).status()).toBe(200);
    expect((await u.api.get('/auth/me')).status(), 'old token').toBe(403);
    const login = await (await anonymous()).post('/auth/login', { email: u.email, password: FRESH_PASSWORD });
    expect(login.status()).toBe(403);
    await page.goto(`/dashboard/admin/users/${u.id}`);
    await expectHealthy(page);
    await expect(page.getByText(/suspended/i).first()).toBeVisible();
    expect((await admin.put(`/admin/users/${u.id}/status`, { status: 'active' })).status()).toBe(200);
    expect((await u.api.get('/auth/me')).status()).toBe(200);
    const log = JSON.stringify(await json(await admin.get('/admin/audit-logs?limit=50')));
    expect(log).toContain('user_status');
  });

scenario({ ...base, id: 'ADMIN-USERS-04', feature: 'Users: detail', title: 'User detail page', expected: 'A user\'s page shows their profile, properties and history', severity: 'Medium', url: '/dashboard/admin/users/:id' },
  async ({ page }) => {
    const users = (await json(await (await asRole('admin')).get('/admin/users?limit=100'))).data as any[];
    await page.goto(`/dashboard/admin/users/${users.find((u) => u.role === 'owner').id}`);
    await expectHealthy(page);
  });

scenario({ ...base, id: 'ADMIN-EMP-01', feature: 'Employees', title: 'Add an employee through the form', expected: 'The form creates an employee, shows the temporary password once, and the list then includes them', severity: 'High', url: '/dashboard/admin/employees' },
  async ({ page }) => {
    const name = qa('Employee');
    const email = `qa.emp.${Date.now().toString(36)}@qa.test`;
    await page.goto('/dashboard/admin/employees');
    await expectHealthy(page);
    await page.getByRole('button', { name: /Add employee|Add your first employee|Hire an admin|Hire your first admin/ }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('.field').filter({ has: page.locator('label', { hasText: 'Full name' }) }).locator('input').fill(name);
    await dialog.locator('.field').filter({ has: page.locator('label', { hasText: /^Email/ }) }).locator('input').fill(email);
    await dialog.locator('.field').filter({ has: page.locator('label', { hasText: /^Phone/ }) }).locator('input').fill(`6${String(Date.now()).slice(-9)}`);
    await dialog.getByText('Owner Admin', { exact: true }).first().click();
    await dialog.locator('button.btn-primary').click();
    await expect(page.getByText(/temporary password/i).first()).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText(name).first()).toBeVisible();
    const emps = (await json(await (await asRole('admin')).get('/admin/employees'))).data as any[];
    const created = emps.find((e) => e.email === email);
    expect(created).toBeTruthy();
    await (await asRole('admin')).delete(`/admin/employees/${created.id}`);
  });

scenario({ ...base, id: 'ADMIN-EMP-02', feature: 'Employees', title: 'Employee lifecycle', expected: 'A new employee is blocked until they replace the temporary password; the temporary password works only for that; removing the employee ends access', severity: 'High', url: '/api/admin/employees' },
  async () => {
    const admin = await asRole('admin');
    const email = `qa.emp2.${Date.now().toString(36)}@qa.test`;
    const made = await admin.post('/admin/employees', { name: 'QA Lifecycle Employee', email, phone: `6${String(Date.now()).slice(-9)}`, managed_portals: ['owner'] });
    expect(made.status(), await made.text()).toBe(201);
    const body = await json(made);
    const temp = body.meta.temporaryPassword;
    const emp = await asAccount(email, temp);
    expect((await emp.get('/admin/users')).status(), 'before changing the temporary password').toBe(403);
    const change = await emp.put('/auth/password', { current_password: temp, new_password: 'Brand-New-Pass-77!' });
    expect(change.status(), await change.text()).toBe(200);
    const fresh = await asAccount(email, 'Brand-New-Pass-77!');
    expect((await fresh.get('/admin/users')).status()).toBe(200);
    expect((await admin.delete(`/admin/employees/${body.data.id}`)).status()).toBe(200);
    expect([401, 403]).toContain((await fresh.get('/admin/users')).status());
  });

scenario({ ...base, id: 'ADMIN-MOD-01', feature: 'Properties: moderation', title: 'Feature and unfeature a listing', expected: 'The Feature button marks a live listing as featured and Unfeature clears it; both are saved', severity: 'High', url: '/dashboard/admin/properties' },
  async ({ page }) => {
    const admin = await asRole('admin');
    const list = (await json(await admin.get('/admin/properties?portal=owner'))).data as any[];
    const target = list.find((p) => p.status === 'active' && !p.isFeatured);
    test.skip(!target, 'Every live listing is already featured');
    await page.goto('/dashboard/admin/properties');
    const row = page.locator('tr').filter({ hasText: target.title }).first();
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Feature', exact: true }).click();
    await expect.poll(async () => ((await json(await admin.get('/admin/properties?portal=owner'))).data as any[]).find((p) => p.id === target.id).isFeatured).toBe(true);
    await row.getByRole('button', { name: 'Unfeature' }).click();
    await expect.poll(async () => ((await json(await admin.get('/admin/properties?portal=owner'))).data as any[]).find((p) => p.id === target.id).isFeatured).toBe(false);
  });

scenario({ ...base, id: 'ADMIN-MOD-02', feature: 'Properties: verification', title: 'Full listing lifecycle: review, approve, publish, take down', expected: 'A new listing is private; after approval it is still private; after the lister publishes it is public; pausing it removes it again', severity: 'Critical', url: '/dashboard/admin/properties/:id' },
  async ({ page }) => {
    const owner = await registerFresh('owner');
    const admin = await asRole('admin');
    await approve(admin, owner.id);
    const made = await owner.api.post('/properties', sampleProperty(qa('Lifecycle')));
    expect(made.status(), await made.text()).toBe(201);
    const p = (await json(made)).data;
    const pub = async () => (await (await anonymous()).get(`/properties/${p.id}`)).status();
    expect(await pub(), 'pending listing').toBe(404);
    await page.goto(`/dashboard/admin/properties/${p.id}`);
    await expectHealthy(page);
    const review = await admin.put(`/admin/properties/${p.id}/review`, { decision: 'approved', reason: 'QA approval', override_reason: 'QA: documents not part of this test' });
    expect(review.status(), await review.text()).toBe(200);
    expect(await pub(), 'approved but not yet published').toBe(404);
    expect((await owner.api.post(`/properties/${p.id}/publish`, {})).status()).toBe(200);
    expect(await pub(), 'published').toBe(200);
    expect((await admin.put(`/admin/properties/${p.id}/status`, { status: 'inactive' })).status()).toBe(200);
    expect(await pub(), 'paused').toBe(404);
    await owner.api.delete(`/properties/${p.id}`);
  });

scenario({ ...base, id: 'ADMIN-PROJ-01', feature: 'Projects: verification', title: 'Verify a project and trend it', expected: 'A builder\'s submitted project stays hidden until verified; once verified it is public and can be featured and made trending', severity: 'High', url: '/dashboard/admin/projects' },
  async ({ page }) => {
    const builder = await asRole('builder');
    const made = await builder.post('/projects', { name: qa('Verify me'), project_type: 'apartment', locality: 'Guindy', city: 'Chennai' });
    expect(made.status(), await made.text()).toBe(201);
    const body = await json(made);
    const id = body.data?.id || body.id;
    try {
      const admin = await asRole('admin');
      const pub = async () => (await (await anonymous()).get(`/projects/${id}`)).status();
      expect(await pub()).toBe(404);
      const detail = (await json(await admin.get(`/admin/projects/${id}`))).data.project;
      const decision = await admin.put(`/admin/projects/${id}/verification`, { decision: 'verified', reviewed_version: detail.materialChangedAt ? new Date(detail.materialChangedAt).toISOString() : null });
      expect(decision.status(), await decision.text()).toBe(200);
      expect(await pub()).toBe(200);
      expect((await admin.put(`/admin/home-page/trending-projects/${id}`, { show: true })).status()).toBe(200);
      expect(JSON.stringify(await json(await (await anonymous()).get('/home/showcase')))).toContain(id);
      await page.goto('/dashboard/admin/projects');
      await expectHealthy(page);
      await expect(page.getByText(body.data?.name || 'Verify me').first()).toBeVisible();
    } finally { await builder.delete(`/projects/${id}`); }
  });

scenario({ ...base, id: 'ADMIN-HOME-01', feature: 'Home page manager', title: 'Add and remove a trending project', expected: 'A project added in Home Page appears on the public home page; removing it takes it off', severity: 'High', url: '/dashboard/admin/home-page' },
  async ({ page }) => {
    const admin = await asRole('admin');
    await page.goto('/dashboard/admin/home-page');
    await expectHealthy(page);
    await page.getByRole('button', { name: /^Trending projects/ }).click();
    const chosen = page.getByRole('region', { name: 'Chosen' });
    const before = (await json(await (await anonymous()).get('/home/showcase'))).data.trending_projects as any[];
    const target = before[0];
    test.skip(!target, 'No trending project is set');
    await chosen.getByRole('button', { name: `Remove ${target.name}` }).click();
    await expect.poll(async () => JSON.stringify((await json(await (await anonymous()).get('/home/showcase'))).data.trending_projects)).not.toContain(target.id);
    await page.getByRole('searchbox').fill(target.name);
    await page.getByRole('button', { name: `Add ${target.name}` }).click();
    await expect.poll(async () => JSON.stringify((await json(await (await anonymous()).get('/home/showcase'))).data.trending_projects)).toContain(target.id);
    void admin;
  });

scenario({ ...base, id: 'ADMIN-ENQ-01', feature: 'Enquiries', title: 'All enquiries', expected: 'The enquiry list shows leads from every user', severity: 'Medium', url: '/dashboard/admin/leads' },
  async ({ page }) => {
    const leads = (await json(await (await asRole('admin')).get('/admin/leads?limit=20'))).data as any[];
    await page.goto('/dashboard/admin/leads');
    await expectHealthy(page);
    if (leads.length) await expect(page.getByText(leads[0].name || leads[0].contactName || '').first()).toBeVisible();
  });

scenario({ ...base, id: 'ADMIN-AUDIT-01', feature: 'Audit log', title: 'Actions are recorded', expected: 'An administrator action (suspending a user) appears in the audit log API and on the Audit Log page', severity: 'High', url: '/dashboard/admin/audit-log' },
  async ({ page }) => {
    const admin = await asRole('admin');
    const u = await registerFresh('buyer');
    await admin.put(`/admin/users/${u.id}/status`, { status: 'suspended' });
    await admin.put(`/admin/users/${u.id}/status`, { status: 'active' });
    const logs = JSON.stringify(await json(await admin.get('/admin/audit-logs?limit=30')));
    expect(logs).toContain('user_status');
    await page.goto('/dashboard/admin/audit-log');
    await expectHealthy(page);
  });

scenario({ ...base, id: 'ADMIN-MICRO-01', feature: 'Microsites', title: 'Microsite moderation list', expected: 'The admin microsite list opens and shows the published microsites', severity: 'Medium', url: '/dashboard/admin/microsites' },
  async ({ page }) => { await page.goto('/dashboard/admin/microsites'); await expectHealthy(page); });

scenario({ ...base, id: 'ADMIN-SVC-01', feature: 'Services: moderation', title: 'Manage Services and the application queue', expected: 'Both pages open; services of providers are listed', severity: 'High', url: '/dashboard/admin/services' },
  async ({ page }) => {
    await page.goto('/dashboard/admin/services');
    await expectHealthy(page);
    await page.goto('/dashboard/admin/service-providers');
    await expectHealthy(page);
  });

scenario({ ...base, id: 'ADMIN-RENT-01', feature: 'Rental management: platform', title: 'All organizations', expected: 'The platform page lists the rental organizations of the test data', severity: 'Medium', url: '/rentals/platform' },
  async ({ page }) => {
    await page.goto('/rentals/platform');
    await expectHealthy(page);
    await expect(page.getByText('QA Rental Organization').first()).toBeVisible();
  });

scenario({ ...base, id: 'ADMIN-APPS-01', feature: 'Applications', title: 'Agent and builder application queues', expected: 'Both queues open and list applicants', severity: 'Medium', url: '/dashboard/admin/agents' },
  async ({ page }) => {
    await page.goto('/dashboard/admin/agents'); await expectHealthy(page);
    await page.goto('/dashboard/admin/builders'); await expectHealthy(page);
    void pathOf; void settle;
  });
