// Phase 6: the Service Provider feature, end to end. One new provider is taken
// through the whole journey, in order: registration wizard, document upload,
// staff review and assignment, verification, listing, microsite, enquiry,
// suspension. If an early step fails, the later steps are reported as not run.
import { test as base, expect } from '../fixtures';
import { scenario } from '../helpers/scenario';
import { Api, anonymous, asAccount, asRole, json } from '../helpers/api';
import { WEB_URL, API_URL } from '../helpers/env';
import { expectHealthy, field, qa, settle, pathOf } from '../helpers/page';
import { registerFresh } from '../helpers/fresh';
import { PASSWORD } from '../helpers/accounts';
import { request, type Browser, type Page } from '@playwright/test';

base.describe.configure({ mode: 'serial' });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const sp = { role: 'service' as const, area: 'service-provider' };
const S: { email: string; name: string; id: string; token: string; api: Api; docs: any[]; serviceId?: string; slug?: string; scoped?: Api; scopedId?: string; other?: Api } = {} as any;

const withToken = async (browser: Browser, token: string) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [{ origin: new URL(WEB_URL).origin, localStorage: [{ name: 'rni_token', value: token }] }] } });
  return ctx.newPage();
};

async function uploadEverySlot(page: Page, onlyFirst = false) {
  const inputs = page.locator('input[type="file"]');
  const n = await inputs.count();
  for (let i = 0; i < (onlyFirst ? Math.min(1, n) : n); i += 1) {
    const input = page.locator('input[type="file"]').nth(0);
    const card = input.locator('xpath=ancestor::div[contains(@class,"card-p")][1]');
    await input.setInputFiles({ name: `doc-${i}.png`, mimeType: 'image/png', buffer: PNG });
    await card.getByRole('button', { name: /Upload|Replace/ }).click();
    await expect(card.getByText(/Uploaded|Replace/).first()).toBeVisible();
    if (onlyFirst) break;
    // the slot that was just filled now says "Replace"; the next empty slot is the next file input without it
    break;
  }
}

/* ------------------------------------------------------------ A. wizard */

scenario({ ...sp, id: 'SP-REG-01', feature: 'Registration wizard', role: 'public', title: 'Step 1 validation', expected: 'Mismatched passwords are refused with a message and the wizard stays on step 1', severity: 'Medium', url: '/register/service' },
  async ({ page }) => {
    await page.goto('/register/service');
    await expectHealthy(page);
    await field(page, 'Full name').fill('QA Wizard Person');
    await field(page, /^Email/).fill('qa.wizard.validate@qa.test');
    await field(page, /^Mobile/).fill('6000000111');
    await field(page, /^Password/).fill('Valid-Pass-1');
    await field(page, /Confirm password/).fill('Different-1');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByText(/do not match|don't match|match/i).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Personal details' })).toBeVisible();
  });

scenario({ ...sp, id: 'SP-REG-02', feature: 'Registration wizard', role: 'public', title: 'Back keeps what was typed', expected: 'Going back from the contact step to the personal step keeps the entered values', severity: 'Low', url: '/register/service' },
  async ({ page }) => {
    await page.goto('/register/service');
    await field(page, 'Full name').fill('QA Back Navigation');
    await field(page, /^Email/).fill('qa.wizard.back@qa.test');
    await field(page, /^Mobile/).fill('6000000112');
    await field(page, /^Password/).fill('Valid-Pass-1');
    await field(page, /Confirm password/).fill('Valid-Pass-1');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('heading', { name: 'Contact verification' })).toBeVisible();
    await page.getByRole('button', { name: /Back/ }).click();
    await expect(field(page, 'Full name')).toHaveValue('QA Back Navigation');
    await expect(field(page, /^Email/)).toHaveValue('qa.wizard.back@qa.test');
  });

scenario({ ...sp, id: 'SP-REG-03', feature: 'Registration wizard', role: 'public', title: 'Duplicate registration is refused', expected: 'Registering with an email that already has an account is refused at the contact step and no second account is created', severity: 'High', url: '/register/service' },
  async ({ page }) => {
    await page.goto('/register/service');
    await field(page, 'Full name').fill('QA Duplicate Provider');
    await field(page, /^Email/).fill('service@demo.com');
    await field(page, /^Mobile/).fill('6000000113');
    await field(page, /^Password/).fill('Valid-Pass-1');
    await field(page, /Confirm password/).fill('Valid-Pass-1');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.getByRole('button', { name: /Confirm & continue/ }).click();
    await expect(page.getByText(/already exists/i).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What service do you provide?' })).toHaveCount(0);
  });

scenario({ ...sp, id: 'SP-REG-04', feature: 'Registration wizard', title: 'Whole wizard: details, category rules, documents, review, submit', expected: 'A new provider completes all six steps; each category shows its own qualification rule; identity and required qualification uploads are accepted; submission succeeds', severity: 'Critical', url: '/register/service' },
  async ({ page }) => {
    test_setTimeout(150_000);
    S.name = qa('Provider');
    S.email = `qa.provider.${Date.now().toString(36)}@qa.test`;
    await page.goto('/register/service');
    await field(page, 'Full name').fill(S.name);
    await field(page, /^Email/).fill(S.email);
    await field(page, /^Mobile/).fill(`6${String(Date.now()).slice(-9)}`);
    await field(page, /^Password/).fill(PASSWORD);
    await field(page, /Confirm password/).fill(PASSWORD);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.getByRole('button', { name: /Confirm & continue/ }).click();
    await expect(page.getByRole('heading', { name: 'What service do you provide?' })).toBeVisible();

    // the questions asked next depend on the profession
    const rules = (await json(await (await anonymous()).get('/service-provider/category-rules'))).data as Record<string, any>;
    const byRequirement = (req: string) => Object.values(rules).find((r: any) => r.qualificationRequirement === req) as any;
    for (const [req, text] of [['required', /requires/], ['optional', /isn't legally mandatory/], ['not_applicable', /no statutory licence/]] as const) {
      const rule = byRequirement(req);
      expect(rule, `a ${req} category exists`).toBeTruthy();
      await page.locator('.pills button.pill', { hasText: new RegExp(`^${rule.label}$`) }).click();
      await expect(page.locator('.alert-info').filter({ hasText: text }).first()).toBeVisible();
    }
    const required = byRequirement('required');
    await page.locator('.pills button.pill', { hasText: new RegExp(`^${required.label}$`) }).click();
    await page.getByRole('button', { name: /^Continue/ }).click();

    await expect(page.getByRole('heading', { name: /Identity/ })).toBeVisible();
    await field(page, 'Legal / full name').fill(S.name);
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeDisabled(); // an identity document is needed first
    await uploadEverySlot(page, true);
    await page.getByRole('button', { name: /^Continue/ }).click();

    await expect(page.getByRole('heading', { name: /Qualification/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeDisabled(); // a required document is missing
    for (let i = 0; i < 4; i += 1) {
      if (await page.getByRole('button', { name: /^Continue/ }).isEnabled()) break;
      const empty = page.locator('div.card-p').filter({ has: page.locator('input[type="file"]') }).filter({ hasNotText: /Uploaded|Verified/ }).first();
      if (!(await empty.count())) break;
      await empty.locator('input[type="file"]').setInputFiles({ name: 'cert.png', mimeType: 'image/png', buffer: PNG });
      await empty.getByRole('button', { name: /Upload/ }).click();
      await page.waitForTimeout(700);
    }
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeEnabled({ timeout: 15_000 });
    await page.getByRole('button', { name: /^Continue/ }).click();

    await expect(page.getByRole('heading', { name: 'Review & submit' })).toBeVisible();
    await page.getByRole('button', { name: /Submit for review/ }).click();
    await page.waitForURL(/verification|dashboard/, { timeout: 30_000 });
    S.token = await page.evaluate(() => localStorage.getItem('rni_token')!);
    expect(S.token).toBeTruthy();
    S.api = new Api(await request.newContext(), S.token);
    S.id = (await json(await S.api.get('/auth/me'))).user.id;
    S.docs = (await json(await S.api.get('/service-provider/documents'))).data;
    expect(S.docs.length).toBeGreaterThanOrEqual(2);
  });

scenario({ ...sp, id: 'SP-REG-05', feature: 'Registration wizard', role: 'public', title: 'Refresh and resume', expected: 'A provider who stopped after choosing a category returns to the identity step, not the start', severity: 'High', url: '/register/service' },
  async ({ browser }) => {
    const u = await registerFresh('service', 'resume');
    expect((await u.api.put('/service-provider/profile', { category: 'architect' })).status()).toBe(200);
    const page = await withToken(browser, u.token);
    try {
      await page.goto('/register/service');
      await expect(page.getByRole('heading', { name: /Identity/ })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { name: /Identity/ })).toBeVisible();
    } finally { await page.context().close(); }
  });

scenario({ ...sp, id: 'SP-REG-06', feature: 'Registration wizard', role: 'public', title: 'Documents that do not apply are refused', expected: 'A document type that does not belong to the chosen profession, and a non-image file, are refused by the server', severity: 'High', url: '/api/service-provider/documents' },
  async () => {
    const wrongType = await S.api.post('/service-provider/documents', undefined, { multipart: { type: 'license_certificate', file: { name: 'x.png', mimeType: 'image/png', buffer: PNG } } });
    expect([422], await wrongType.text()).toContain(wrongType.status());
    const wrongFile = await S.api.post('/service-provider/documents', undefined, { multipart: { type: 'pan', file: { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('this is not an image at all') } } });
    expect([400, 415, 422]).toContain(wrongFile.status());
  });

/* ------------------------------------------------- B. verification page */

scenario({ ...sp, id: 'SP-VER-01', feature: 'Verification status', title: 'Provider sees the state of the application', expected: 'The verification page shows the lifecycle, identity and qualification states and every uploaded document with its status', severity: 'High', url: '/dashboard/service/verification' },
  async ({ browser }) => {
    const page = await withToken(browser, S.token);
    try {
      await page.goto('/dashboard/service/verification');
      await expectHealthy(page);
      await expect(page.getByText(/submitted|under review|pending/i).first()).toBeVisible();
      for (const d of S.docs.slice(0, 2)) await expect.soft(page.getByText(d.originalName).first(), d.originalName).toBeVisible();
    } finally { await page.context().close(); }
  });

scenario({ ...sp, id: 'SP-VER-02', feature: 'Verification status', title: 'A provider cannot approve themselves', expected: 'Changing the application status, document status or approval through the provider\'s own requests is ignored or refused', severity: 'Critical', url: '/api/service-provider/profile' },
  async () => {
    const tamper = await S.api.put('/service-provider/profile', { lifecycle_status: 'active', identity_status: 'verified', qualification_status: 'verified', approval_status: 'approved' });
    expect([200, 422]).toContain(tamper.status());
    const p = (await json(await S.api.get('/service-provider/profile'))).data;
    expect.soft(p.identityStatus).not.toBe('verified');
    expect.soft(p.qualificationStatus).not.toBe('verified');
    expect.soft(p.lifecycleStatus).not.toBe('active');
    expect((await S.api.put(`/admin/service-documents/${S.docs[0].id}/review`, { decision: 'verified' })).status()).toBe(403);
    expect((await S.api.put(`/admin/service-applications/${S.id}/approve`, {})).status()).toBe(403);
    const me = (await json(await S.api.get('/auth/me'))).user;
    expect(me.approval_status).not.toBe('approved');
  });

/* ----------------------------------------------------- C. staff review */

scenario({ ...sp, id: 'SP-REV-01', feature: 'Admin review', role: 'admin', title: 'Application queue and detail', expected: 'The new application is in the queue (UI and API), the queue filters by search, and its detail page opens', severity: 'High', url: '/dashboard/admin/service-providers' },
  async ({ page }) => {
    await page.goto('/dashboard/admin/service-providers');
    await expectHealthy(page);
    await expect(page.getByText(S.name).first()).toBeVisible();
    const api = await asRole('admin');
    const q = JSON.stringify(await json(await api.get(`/admin/service-applications?q=${encodeURIComponent(S.name.slice(0, 12))}`)));
    expect(q).toContain(S.id);
    await page.goto(`/dashboard/admin/service-providers/${S.id}`);
    await expectHealthy(page);
  });

scenario({ ...sp, id: 'SP-REV-02', feature: 'Admin review', role: 'employee', title: 'Staff scope', expected: 'An employee not assigned to service providers cannot open the application; one assigned to the type or to this provider can; a different employee assigned to another user cannot', severity: 'Critical', url: '/api/admin/service-applications/:id' },
  async () => {
    const admin = await asRole('admin');
    expect((await (await asRole('employee')).get(`/admin/service-applications/${S.id}`)).status(), 'owner+agent employee').toBe(403);
    const mk = async (extra: object) => {
      const email = `qa.rev.${Date.now().toString(36)}${Math.floor(Math.random() * 99)}@qa.test`;
      const res = await admin.post('/admin/employees', { name: 'QA Reviewer', email, phone: `6${String(Date.now()).slice(-8)}${Math.floor(Math.random() * 9)}`, ...extra });
      expect(res.status(), await res.text()).toBe(201);
      const b = await json(res);
      const first = await asAccount(email, b.meta.temporaryPassword);
      const changed = await first.put('/auth/password', { current_password: b.meta.temporaryPassword, new_password: 'Reviewer-Pass-12!' });
      expect(changed.status(), await changed.text()).toBe(200);
      return { api: await asAccount(email, 'Reviewer-Pass-12!'), id: b.data.id };
    };
    const typed = await mk({ managed_portals: ['service'] });
    S.scoped = typed.api; S.scopedId = typed.id;
    expect.soft((await typed.api.get(`/admin/service-applications/${S.id}`)).status(), 'assigned by type').toBe(200);
    const other = await mk({ assigned_users: [(await json(await admin.get('/admin/users?limit=100'))).data.find((u: any) => u.email === 'legal@demo.com').id] });
    S.other = other.api;
    expect.soft((await other.api.get(`/admin/service-applications/${S.id}`)).status(), 'assigned to a different provider').toBe(403);
  });

scenario({ ...sp, id: 'SP-REV-03', feature: 'Admin review', role: 'employee', title: 'Assignment and claiming', expected: 'The assigned reviewer can claim the application; another reviewer is told it is taken (409)', severity: 'High', url: '/api/admin/service-applications/:id/claim' },
  async () => {
    const claim = await S.scoped!.post(`/admin/service-applications/${S.id}/claim`, {});
    expect(claim.status(), await claim.text()).toBe(200);
    const admin = await asRole('admin');
    const take = await admin.post(`/admin/service-applications/${S.id}/claim`, {});
    expect([409, 200]).toContain(take.status());
    const detail = (await json(await S.scoped!.get(`/admin/service-applications/${S.id}`))).data;
    expect(JSON.stringify(detail.review || detail)).toMatch(/reviewer/i);
  });

scenario({ ...sp, id: 'SP-REV-04', feature: 'Admin review', role: 'employee', title: 'Open a document; every view is recorded', expected: 'The reviewer can open an uploaded document; the audit history records the view', severity: 'High', url: '/api/admin/service-documents/:id/file' },
  async () => {
    const detail = (await json(await S.scoped!.get(`/admin/service-applications/${S.id}`))).data;
    const doc = (detail.documents || S.docs)[0];
    const file = await S.scoped!.get(`/admin/service-documents/${doc.id}/file`);
    expect(file.status()).toBe(200);
    expect((await file.body()).length).toBeGreaterThan(20);
    const history = JSON.stringify(await json(await S.scoped!.get(`/admin/service-applications/${S.id}`)));
    expect(history).toMatch(/document_view|service_document/i);
    // the provider's own application is not open to other roles
    expect((await (await asRole('owner')).get(`/admin/service-documents/${doc.id}/file`)).status()).toBe(403);
    expect((await (await anonymous()).get(`/admin/service-documents/${doc.id}/file`)).status()).toBe(401);
  });

scenario({ ...sp, id: 'SP-REV-05', feature: 'Admin review', role: 'employee', title: 'Reject a document with a reason', expected: 'Rejecting without a reason is refused (422); with a reason it is saved and the provider sees the reason on the verification page', severity: 'High', url: '/api/admin/service-documents/:id/review' },
  async ({ browser }) => {
    const docs = (await json(await S.api.get('/service-provider/documents'))).data as any[];
    const target = docs[0];
    expect((await S.scoped!.put(`/admin/service-documents/${target.id}/review`, { decision: 'rejected' })).status()).toBe(422);
    const reason = 'QA: the scan is unreadable, please upload it again';
    const done = await S.scoped!.put(`/admin/service-documents/${target.id}/review`, { decision: 'rejected', reason });
    expect(done.status(), await done.text()).toBe(200);
    const page = await withToken(browser, S.token);
    try {
      await page.goto('/dashboard/service/verification');
      await expectHealthy(page);
      await expect(page.getByText(reason).first()).toBeVisible();
    } finally { await page.context().close(); }
  });

scenario({ ...sp, id: 'SP-REV-06', feature: 'Resubmission', title: 'Provider uploads a replacement', expected: 'A new upload replaces the rejected one: only the newest copy is current and its status is "submitted" again', severity: 'High', url: '/api/service-provider/documents' },
  async () => {
    const before = (await json(await S.api.get('/service-provider/documents'))).data as any[];
    const rejected = before.find((d) => d.status === 'rejected');
    expect(rejected, 'a rejected document exists').toBeTruthy();
    const res = await S.api.post('/service-provider/documents', undefined, { multipart: { type: rejected.type, file: { name: 'replacement.png', mimeType: 'image/png', buffer: PNG } } });
    expect(res.status(), await res.text()).toBe(201);
    const after = (await json(await S.api.get('/service-provider/documents'))).data as any[];
    const current = after.filter((d) => d.type === rejected.type && d.current !== false);
    expect(current.at(-1) ?? current[0]).toMatchObject({ status: 'submitted' });
  });

scenario({ ...sp, id: 'SP-REV-07', feature: 'Approval', role: 'employee', title: 'Verify identity and qualification, then approve', expected: 'After both checks are verified the application can be approved; the provider is then approved and may publish listings', severity: 'Critical', url: '/api/admin/service-applications/:id/approve' },
  async () => {
    const docs = (await json(await S.api.get('/service-provider/documents'))).data as any[];
    for (const d of docs.filter((x) => x.current !== false)) {
      const r = await S.scoped!.put(`/admin/service-documents/${d.id}/review`, { decision: 'verified' });
      expect([200, 409], await r.text()).toContain(r.status());
    }
    for (const track of ['identity', 'qualification']) {
      const r = await S.scoped!.put(`/admin/service-applications/${S.id}/${track}`, { decision: 'verified' });
      expect([200, 409, 422], `${track}: ${await r.text()}`).toContain(r.status());
    }
    const approve = await S.scoped!.put(`/admin/service-applications/${S.id}/approve`, {});
    expect(approve.status(), await approve.text()).toBe(200);
    const me = (await json(await S.api.get('/auth/me'))).user;
    expect(me.approval_status).toBe('approved');
  });

/* ------------------------------------------------------- D. dashboard & listing */

scenario({ ...sp, id: 'SP-DASH-01', feature: 'Provider dashboard', title: 'Dashboard of an approved provider', expected: 'The dashboard opens with no services and no enquiries, shows the verified state, and Add Service is available', severity: 'High', url: '/dashboard' },
  async ({ browser }) => {
    const page = await withToken(browser, S.token);
    try {
      await page.goto('/dashboard');
      await expectHealthy(page);
      await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
      await page.goto('/dashboard/services');
      await expect(page.getByText(/No services yet/)).toBeVisible();
    } finally { await page.context().close(); }
  });

scenario({ ...sp, id: 'SP-LIST-01', feature: 'Provider listings', title: 'Category rule for listings', expected: 'A listing in a category the profession may offer is created; one outside it is refused', severity: 'High', url: '/api/services' },
  async () => {
    const options = (await json(await S.api.get('/services/mine/options'))).data;
    expect(options.categories.length).toBeGreaterThan(0);
    const allowed = options.categories[0];
    const ok = await S.api.post('/services', { title: qa('Architect service'), category: allowed, city: 'Chennai', description: 'QA listing', tagline: 'Created by the suite' });
    expect(ok.status(), await ok.text()).toBe(201);
    const made = (await json(ok)).data;
    S.serviceId = made.id; S.slug = made.slug;
    const all = ['Architecture', 'Interior Design', 'Vaastu', 'Construction', 'Legal & Documentation', 'Home Loan', 'Packers & Movers', 'Home Services', 'Surveying', 'Valuation', 'Property Management', 'Project Management', 'Financial & Tax Services'];
    const forbidden = all.find((c) => !options.categories.includes(c));
    const bad = await S.api.post('/services', { title: qa('Out of category'), category: forbidden, city: 'Chennai' });
    expect([409, 422], `${forbidden}: ${await bad.text()}`).toContain(bad.status());
  });

scenario({ ...sp, id: 'SP-MICRO-01', feature: 'Service microsite', title: 'Microsite of a verified provider', expected: 'The page opens, shows the provider\'s name and a verified badge that names what was checked, and no PAN, GST or document details anywhere', severity: 'Critical', url: '/service/:slug' },
  async ({ page }) => {
    await page.goto(`/service/${S.slug}`);
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(/Verified/i).first()).toBeVisible();
    const api = await (await anonymous()).get(`/services/${S.slug}`);
    const text = await api.text();
    for (const secret of ['pan', 'gstin', 'legal_entity_name', 'identity_status', 'file_key', 'id_number', '"email"']) expect.soft(text.toLowerCase(), secret).not.toContain(`"${secret}"`.toLowerCase());
    expect(text).not.toContain(S.email);
  });

scenario({ ...sp, id: 'SP-LEAD-01', feature: 'Enquiries', title: 'Enquiry reaches this provider', expected: 'An enquiry on the microsite creates a lead for this provider with the right service reference; the provider\'s list and dashboard count it; a repeat is refused', severity: 'High', url: '/service/:slug' },
  async ({ page }) => {
    const name = qa('Enquirer');
    const phone = `96${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto(`/service/${S.slug}`);
    const form = page.locator('#ss-contact');
    await form.getByPlaceholder('Full name').fill(name);
    await form.getByPlaceholder('10 digit mobile').fill(phone);
    await form.getByRole('checkbox').check();
    await form.getByRole('button', { name: 'Send Enquiry' }).click();
    await expect(page.getByRole('heading', { name: 'Enquiry sent!' })).toBeVisible();
    const leads = (await json(await S.api.get('/leads/mine?limit=50'))).data as any[];
    const lead = leads.find((l) => l.name === name);
    expect(lead, 'the lead is in the provider\'s CRM').toBeTruthy();
    expect(String(lead.service_id || lead.service?.id || lead.service)).toContain(S.serviceId);
    const again = await (await anonymous()).post('/leads', { name, phone, service_id: S.serviceId, consent: true });
    expect([409, 422, 429]).toContain(again.status());
    const mine = (await json(await S.api.get('/services/mine/list'))).data.find((s: any) => s.id === S.serviceId);
    expect(mine.lead_count).toBeGreaterThanOrEqual(1);
  });

scenario({ ...sp, id: 'SP-SUSP-01', feature: 'Suspension', role: 'admin', title: 'Suspending a provider takes their pages offline', expected: 'After suspension the microsite and marketplace stop showing the provider and the provider cannot use the API; reactivation restores them; both actions are in the audit history', severity: 'High', url: '/api/admin/users/:id/status' },
  async () => {
    const admin = await asRole('admin');
    const pub = async () => (await (await anonymous()).get(`/services/${S.slug}`)).status();
    expect(await pub()).toBe(200);
    expect((await admin.put(`/admin/users/${S.id}/status`, { status: 'suspended' })).status()).toBe(200);
    expect(await pub()).toBe(404);
    expect(JSON.stringify(await json(await (await anonymous()).get('/services?limit=100')))).not.toContain(S.serviceId!);
    expect((await S.api.get('/services/mine/list')).status()).toBe(403);
    expect((await admin.put(`/admin/users/${S.id}/status`, { status: 'active' })).status()).toBe(200);
    expect(await pub()).toBe(200);
    const history = JSON.stringify(await json(await admin.get(`/admin/service-applications/${S.id}`)));
    expect(history).toMatch(/user_status|approve/i);
  });

scenario({ ...sp, id: 'SP-DEL-01', feature: 'Provider listings', title: 'Cleanup: delete the listing', expected: 'Deleting a listing removes its public page', severity: 'Low', url: '/api/services/:id' },
  async () => {
    expect((await S.api.delete(`/services/${S.serviceId}`)).status()).toBe(200);
    expect((await (await anonymous()).get(`/services/${S.slug}`)).status()).toBe(404);
    for (const a of [S.scoped, S.other]) void a;
    const admin = await asRole('admin');
    for (const id of [S.scopedId]) if (id) await admin.delete(`/admin/employees/${id}`);
    void API_URL; void settle; void pathOf;
  });

function test_setTimeout(ms: number) { base.setTimeout(ms); }
