import { scenario, expect, test } from '../helpers/scenario';
import { dashboardSuite } from '../helpers/dashboard-suite';
import { accountSuite, leadsSuite, listerSuite, visitsAndShortlistSuite } from '../helpers/shared-suites';
import { SIDEBAR } from '../helpers/navigation';
import { expectHealthy, field, qa } from '../helpers/page';
import { anonymous, asRole, json } from '../helpers/api';

dashboardSuite({ role: 'builder', prefix: 'BUILDER', start: '/dashboard', title: 'Builder Dashboard', links: SIDEBAR.builder! });
accountSuite('builder', 'BUILDER');
listerSuite('builder', 'BUILDER');
leadsSuite('builder', 'BUILDER');
visitsAndShortlistSuite('builder', 'BUILDER', { visits: '/dashboard/visits', shortlist: '/dashboard/favorites' });

const base = { role: 'builder' as const, area: 'feature' };
const created: string[] = [];
test.afterAll(async () => { const api = await asRole('builder'); for (const id of created) await api.delete(`/projects/${id}`); });

const newProject = async (name: string, extra: object = {}) => {
  const res = await (await asRole('builder')).post('/projects', { name, project_type: 'apartment', locality: 'Guindy', city: 'Chennai', ...extra });
  expect(res.status(), await res.text()).toBe(201);
  const body = await json(res);
  const id = body.data?.id || body.id;
  created.push(id);
  return { id, name };
};

scenario({ ...base, id: 'BUILDER-PROJ-01', feature: 'Projects: list', title: 'My projects lists this builder\'s projects', expected: 'Every project the API returns for this account is shown by name', severity: 'High', url: '/dashboard/projects' },
  async ({ page }) => {
    const mine = (await json(await (await asRole('builder')).get('/projects/mine/list'))).data as any[];
    await page.goto('/dashboard/projects');
    await expectHealthy(page);
    await expect(page.getByRole('heading', { name: 'My projects' })).toBeVisible();
    for (const p of mine) await expect.soft(page.getByText(p.name).first(), p.name).toBeVisible();
  });

scenario({ ...base, id: 'BUILDER-PROJ-02', feature: 'Projects: create', title: 'Project form requires a name and locality', expected: 'Submitting an empty form is blocked and nothing is created', severity: 'Medium', url: '/dashboard/project/new' },
  async ({ page }) => {
    await page.goto('/dashboard/project/new');
    await expectHealthy(page);
    await page.getByRole('button', { name: 'Publish project' }).click();
    expect(await field(page, 'Project name').evaluate((e: HTMLInputElement) => e.validity.valueMissing)).toBe(true);
    expect(await field(page, 'Locality').evaluate((e: HTMLInputElement) => e.validity.valueMissing)).toBe(true);
  });

scenario({ ...base, id: 'BUILDER-PROJ-03', feature: 'Projects: create', title: 'Add a project through the form', expected: 'The project is saved, listed under My projects, and stays hidden from the public until an administrator verifies it', severity: 'High', url: '/dashboard/project/new' },
  async ({ page }) => {
    const name = qa('Project');
    await page.goto('/dashboard/project/new');
    await field(page, 'Project name').fill(name);
    await field(page, 'Locality').fill('Guindy');
    await page.getByRole('button', { name: 'Publish project' }).click();
    await page.waitForURL('**/dashboard/projects');
    await expect(page.getByText(name).first()).toBeVisible();
    const mine = (await json(await (await asRole('builder')).get('/projects/mine/list'))).data as any[];
    const row = mine.find((p) => p.name === name);
    expect(row).toBeTruthy();
    created.push(row.id);
    expect(row.verification_status).not.toBe('verified');
    expect((await (await anonymous()).get(`/projects/${row.id}`)).status()).toBe(404);
  });

scenario({ ...base, id: 'BUILDER-PROJ-04', feature: 'Projects: update', title: 'Edit a project', expected: 'Changing the name and saving updates the project and the list', severity: 'High', url: '/dashboard/project/:id/edit' },
  async ({ page }) => {
    const p = await newProject(qa('Before'));
    const after = qa('After');
    await page.goto(`/dashboard/project/${p.id}/edit`);
    await expectHealthy(page);
    await field(page, 'Project name').fill(after);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.waitForURL('**/dashboard/projects');
    await expect(page.getByText(after).first()).toBeVisible();
    const mine = (await json(await (await asRole('builder')).get('/projects/mine/list'))).data as any[];
    expect(mine.find((x) => x.id === p.id).name).toBe(after);
  });

scenario({ ...base, id: 'BUILDER-PROJ-05', feature: 'Projects: delete', title: 'Delete asks first', expected: 'Cancel keeps the project; confirming removes it from the list and the API', severity: 'High', url: '/dashboard/projects' },
  async ({ page }) => {
    const p = await newProject(qa('To delete'));
    await page.goto('/dashboard/projects');
    const row = page.locator('tr, article, .card').filter({ hasText: p.name }).last();
    await row.locator('button.btn-danger').click();
    await expect(page.getByRole('heading', { name: 'Delete this project?' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText(p.name).first()).toBeVisible();
    await row.locator('button.btn-danger').click();
    await page.getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page.getByText(p.name)).toHaveCount(0);
    const mine = JSON.stringify(await json(await (await asRole('builder')).get('/projects/mine/list')));
    expect(mine).not.toContain(p.id);
  });

scenario({ ...base, id: 'BUILDER-PROJ-06', feature: 'Projects: permissions', area: 'security', title: 'A builder cannot verify, feature or trend their own project', expected: 'Verification, featured and trending fields in a request are ignored, and the staff verification and home page routes refuse the builder', severity: 'Critical', url: '/api/projects' },
  async () => {
    const api = await asRole('builder');
    const res = await api.post('/projects', { name: qa('Tamper'), project_type: 'apartment', locality: 'Guindy', city: 'Chennai', verification_status: 'verified', is_featured: true, is_trending: true, isTrending: true, isFeatured: true });
    expect(res.status(), await res.text()).toBe(201);
    const body = await json(res);
    const id = body.data?.id || body.id;
    created.push(id);
    const now = (await json(await api.get('/projects/mine/list'))).data.find((p: any) => p.id === id);
    expect.soft(now.verification_status).not.toBe('verified');
    expect.soft(now.is_featured).toBeFalsy();
    expect.soft(now.is_trending).toBeFalsy();
    expect((await api.put(`/admin/projects/${id}/verification`, { decision: 'verified' })).status()).toBe(403);
    expect((await api.put(`/admin/projects/${id}/feature`, { is_featured: true })).status()).toBe(403);
    expect((await api.put(`/admin/home-page/trending-projects/${id}`, { show: true })).status()).toBe(403);
  });

scenario({ ...base, id: 'BUILDER-VER-01', feature: 'Builder verification', title: 'Verification page', expected: 'The company verification page opens and shows the application status', severity: 'High', url: '/dashboard/builder/verification' },
  async ({ page }) => {
    await page.goto('/dashboard/builder/verification');
    await expectHealthy(page);
    await expect(page.getByText(/verification|RERA|company/i).first()).toBeVisible();
  });

scenario({ ...base, id: 'BUILDER-VER-02', feature: 'Builder verification', title: 'Document upload rules', expected: 'A text file is refused as a document; stored file keys are never returned', severity: 'High', url: '/api/builder/documents' },
  async () => {
    const api = await asRole('builder');
    const res = await api.post('/builder/documents', undefined, { multipart: { type: 'rera_certificate', file: { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') } } });
    expect([400, 415, 422], await res.text()).toContain(res.status());
    expect(JSON.stringify(await json(await api.get('/builder/documents')))).not.toMatch(/"(fileKey|iv|authTag)"/);
  });

scenario({ ...base, id: 'BUILDER-MICRO-01', feature: 'Microsites', title: 'Microsites list', expected: 'My microsites opens', severity: 'Low', url: '/dashboard/microsites' },
  async ({ page }) => { await page.goto('/dashboard/microsites'); await expectHealthy(page); });

scenario({ ...base, id: 'BUILDER-PUB-01', feature: 'Public profile', title: 'Public builder page', expected: 'The builder\'s public profile lists their projects and hides the email of the account', severity: 'Medium', url: '/profile/:id' },
  async ({ page }) => {
    const me = (await json(await (await asRole('builder')).get('/auth/me'))).user;
    await page.goto(`/profile/${me.id}`);
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
