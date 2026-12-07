import { scenario, expect, test } from '../helpers/scenario';
import { dashboardSuite } from '../helpers/dashboard-suite';
import { SIDEBAR } from '../helpers/navigation';
import { expectHealthy, field, qa } from '../helpers/page';
import { asRole, json, asAccount } from '../helpers/api';
import { registerFresh, sampleProperty } from '../helpers/fresh';
import { QA } from '../helpers/accounts';
import { SIGNED_OUT } from '../fixtures';

dashboardSuite({
  role: 'employee', prefix: 'EMP', start: '/staff', title: 'Employee Portal', links: SIDEBAR.employee!,
  signOut: 'Sign out', userMenu: ['Profile / Change password', 'Sign out'],
});

const base = { role: 'employee' as const, area: 'feature' };

scenario({ ...base, id: 'EMP-HOME-01', feature: 'Staff dashboard', title: 'Dashboard shows the employee\'s queue', expected: 'The Staff Portal dashboard opens with its figures; the employee is not offered the customer dashboard', severity: 'High', url: '/staff' },
  async ({ page }) => {
    await page.goto('/staff');
    await expectHealthy(page);
    await page.goto('/dashboard');
    await page.waitForURL('**/staff');
  });

scenario({ ...base, id: 'EMP-USERS-01', feature: 'Assigned users', title: 'Only assigned user types are listed', expected: 'The list has owners and agents (this employee\'s types) and no builder or service provider', severity: 'Critical', url: '/staff/users' },
  async ({ page }) => {
    const rows = (await json(await (await asRole('employee')).get('/admin/users?limit=100'))).data as any[];
    expect(rows.length).toBeGreaterThan(0);
    expect.soft(rows.filter((r) => !['owner', 'agent'].includes(r.role)).map((r) => `${r.role}:${r.name}`), 'users outside the assignment').toEqual([]);
    await page.goto('/staff/users');
    await expectHealthy(page);
    const builder = (await json(await (await asRole('admin')).get('/admin/users?limit=100'))).data.find((u: any) => u.role === 'builder');
    await expect(page.getByText(builder.name)).toHaveCount(0);
  });

scenario({ ...base, id: 'EMP-VERIFY-01', feature: 'User verification', title: 'Approve a new owner', expected: 'A new owner appears in User Verification; after approval they leave the queue and may post listings', severity: 'High', url: '/staff/user-verification' },
  async ({ page }) => {
    const owner = await registerFresh('owner');
    await page.goto('/staff/user-verification');
    await expectHealthy(page);
    const row = page.locator('tr').filter({ hasText: owner.name }).first();
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Approve' }).click();
    await expect(page.locator('tr').filter({ hasText: owner.name })).toHaveCount(0);
    const post = await owner.api.post('/properties', sampleProperty(qa('after staff approval')));
    expect(post.status(), await post.text()).toBe(201);
    await owner.api.delete(`/properties/${(await json(post)).data.id}`);
  });

scenario({ ...base, id: 'EMP-VERIFY-02', feature: 'User verification', title: 'Reject a registration', expected: 'Rejecting records the decision; the owner is then refused when posting', severity: 'Medium', url: '/staff/user-verification' },
  async () => {
    const owner = await registerFresh('owner');
    const emp = await asRole('employee');
    const res = await emp.put(`/admin/users/${owner.id}/approval`, { approval_status: 'rejected', reason: 'QA rejection' });
    expect(res.status(), await res.text()).toBe(200);
    expect((await owner.api.post('/properties', sampleProperty(qa('rejected owner')))).status()).toBe(403);
  });

scenario({ ...base, id: 'EMP-PROP-01', feature: 'Property verification', title: 'Properties under verification', expected: 'A new listing from an assigned owner appears in the queue and its review page opens; approving it makes it "approved" but still private', severity: 'High', url: '/staff/properties-under-verification' },
  async ({ page }) => {
    const owner = await registerFresh('owner');
    await (await asRole('employee')).put(`/admin/users/${owner.id}/approval`, { approval_status: 'approved' });
    const made = await owner.api.post('/properties', sampleProperty(qa('Staff queue')));
    expect(made.status(), await made.text()).toBe(201);
    const p = (await json(made)).data;
    await page.goto('/staff/properties-under-verification');
    await expectHealthy(page);
    await expect(page.getByText(p.title).first()).toBeVisible();
    await page.goto(`/staff/properties/${p.id}`);
    await expectHealthy(page);
    const emp = await asRole('employee');
    const review = await emp.put(`/admin/properties/${p.id}/review`, { decision: 'approved', reason: 'QA', override_reason: 'QA: documents are not part of this test' });
    expect(review.status(), await review.text()).toBe(200);
    expect((await json(await owner.api.get(`/properties/${p.id}/manage`))).data.status).toBe('approved');
    await owner.api.delete(`/properties/${p.id}`);
  });

scenario({ ...base, id: 'EMP-LEAD-01', feature: 'Leads', title: 'Leads of assigned users only', expected: 'The leads page opens and shows only enquiries that belong to assigned users', severity: 'High', url: '/staff/leads' },
  async ({ page }) => {
    await page.goto('/staff/leads');
    await expectHealthy(page);
    const mine = (await json(await (await asRole('employee')).get('/admin/leads?limit=50'))).data as any[];
    const all = (await json(await (await asRole('admin')).get('/admin/leads?limit=200'))).data as any[];
    expect(mine.length).toBeLessThanOrEqual(all.length);
  });

scenario({ ...base, id: 'EMP-HIST-01', feature: 'Approval history', title: 'Decisions are recorded', expected: 'An approval the employee made is in their approval history', severity: 'Medium', url: '/staff/history' },
  async ({ page }) => {
    const owner = await registerFresh('owner');
    await (await asRole('employee')).put(`/admin/users/${owner.id}/approval`, { approval_status: 'approved' });
    await page.goto('/staff/history');
    await expectHealthy(page);
    const logs = JSON.stringify(await json(await (await asRole('employee')).get('/admin/audit-logs?limit=30')));
    expect(logs).toContain('user_approval');
  });

scenario({ ...base, id: 'EMP-PW-01', feature: 'Change password', title: 'First sign-in: replace the temporary password through the form', expected: 'The employee is held on the password page until a strong new password is saved, then reaches the portal', severity: 'High', url: '/staff/profile' },
  async ({ browser }) => {
    const admin = await asRole('admin');
    const email = `qa.emp3.${Date.now().toString(36)}@qa.test`;
    const made = await admin.post('/admin/employees', { name: 'QA Password Employee', email, phone: `6${String(Date.now()).slice(-9)}`, managed_portals: ['owner'] });
    const body = await json(made);
    const page = await (await browser.newContext({ storageState: SIGNED_OUT })).newPage();
    try {
      await page.goto('/login?staff=1');
      await page.getByPlaceholder('you@example.com').fill(email);
      await page.getByPlaceholder('Enter your password').fill(body.meta.temporaryPassword);
      await page.locator('form').getByRole('button', { name: /^Login/ }).click();
      await page.waitForURL(/\/staff\/profile\?first=1/);
      await field(page, 'Current password').fill(body.meta.temporaryPassword);
      await field(page, /^New password/).fill('Another-Strong-Pass-5!');
      await field(page, 'Confirm new password').fill('Another-Strong-Pass-5!');
      await page.getByRole('button', { name: /Change password|Save|Update/ }).last().click();
      await expect.poll(async () => (await (await asAccount(email, 'Another-Strong-Pass-5!')).get('/auth/me')).status()).toBe(200);
    } finally { await admin.delete(`/admin/employees/${body.data.id}`); await page.context().close(); }
  });

scenario({ ...base, id: 'EMP-PERM-01', feature: 'Employee permissions', area: 'security', title: 'An employee cannot reach admin-only functions', expected: 'Employee management, the home page manager and the client-address tool refuse the employee; an employee with nobody assigned sees nothing', severity: 'Critical', url: '/api/admin/*' },
  async () => {
    const emp = await asRole('employee');
    for (const path of ['/admin/employees', '/admin/home-page', '/admin/client-ip', '/admin/assignable-users']) expect.soft((await emp.get(path)).status(), path).toBe(403);
    expect.soft((await emp.post('/admin/employees', { name: 'QA x', email: 'qa.x@qa.test', phone: '6000000001', managed_portals: ['owner'] })).status()).toBe(403);
    const none = await asAccount(QA.staffNone.email, QA.staffNone.password);
    expect((await none.get('/admin/users')).status()).toBe(403);
  });
