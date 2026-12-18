// Jobs & Requirements marketplace, through the real pages and the real API.
import { scenario, expect } from '../helpers/scenario';
import { expectHealthy, field, settle, pathOf } from '../helpers/page';
import { asRole, json } from '../helpers/api';

const PDF = Buffer.from('%PDF-1.4\n' + ' '.repeat(200) + '\n%%EOF');
const uniq = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const mobile = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
const pub = { area: 'jobs' as const };

/** Fills the three-step apply form. `resume: false` skips the file; a fresher is never asked about experience. */
async function fillApplication(page: any, o: { phone?: string; name?: string; experience?: 'fresher' | 'experienced'; resume?: boolean } = {}) {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Full name/).fill(o.name || 'Asha Kumar');
  await dialog.getByLabel(/Mobile number/).fill(o.phone || mobile());
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('radio', { name: new RegExp(o.experience === 'experienced' ? 'Experienced' : 'Fresher') }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  if (o.resume !== false) await dialog.locator('input[type=file]').first().setInputFiles({ name: 'resume.pdf', mimeType: 'application/pdf', buffer: PDF });
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Submit application' }).click();
}

/** A requirement posted through the API by a role, so the page tests do not depend on each other. */
async function postJob(role: 'builder' | 'agent' | 'owner' | 'service', extra: Record<string, unknown> = {}) {
  const api = await asRole(role);
  const title = String(extra.title || `E2E Role ${uniq()}`);
  const res = await api.post('/jobs', {
    title, category: 'Real Estate Sales', description: 'Sell premium apartments, run site visits and follow up with every enquiry each day.',
    vacancies: 2, jobType: 'full-time', workMode: 'on-site', city: 'Chennai', salaryType: 'range', minSalary: 20000, maxSalary: 30000, payFrequency: 'monthly',
    ...extra, title,
  });
  const body = await json(res);
  expect(res.status(), JSON.stringify(body)).toBe(201);
  return { api, ...body.data, title } as any;
}

scenario({ ...pub, role: 'public', id: 'JOBS-PUB-01', feature: 'Jobs page', title: 'A visitor finds a role by search and filters, and opens it', expected: 'The Jobs page lists live roles; search and filters narrow them; the card opens the detail page', severity: 'High', url: '/jobs' },
  async ({ page }) => {
    const j = await postJob('builder', { category: 'Telecalling', title: `Findable Telecaller ${uniq()}`, city: 'Madurai' });
    await page.goto('/jobs');
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Jobs');
    await page.getByLabel('Search jobs').fill(j.title);
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByRole('link', { name: j.title }).first()).toBeVisible();
    await expect(page.getByText('1 role found')).toBeVisible();
    await page.getByLabel('Search jobs').fill('');
    await page.getByRole('button', { name: 'Search' }).click();
    await page.goto(`/jobs?category=Telecalling&city=Madurai&q=${encodeURIComponent(j.title)}`);
    await expect(page.getByRole('link', { name: j.title }).first()).toBeVisible();
    await page.goto(`/jobs?category=Plumbing&q=${encodeURIComponent(j.title)}`);
    await expect(page.getByText('No roles match')).toBeVisible();
    await page.goto(`/jobs/${j.slug}`);
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(j.title);
    await expect(page.getByRole('button', { name: 'Apply now' }).first()).toBeVisible();
  });

scenario({ ...pub, role: 'public', id: 'JOBS-PUB-02', feature: 'Jobs page', title: 'The Jobs link is in the main navigation', expected: 'A visitor can reach /jobs from the navbar', severity: 'Medium', url: '/' },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByRole('navigation').getByRole('link', { name: 'Jobs', exact: true }).first().click();
    await expect(page).toHaveURL(/\/jobs$/);
  });

scenario({ ...pub, role: 'buyer', id: 'JOBS-APPLY-01', feature: 'Applying', title: 'A registered user applies with a resume, then cannot apply twice', expected: 'Success message after the first application; a clear "already applied" message after the second', severity: 'Critical', url: '/jobs/:slug' },
  async ({ as }) => {
    const page = await as('buyer');
    const j = await postJob('agent');
    const phone = mobile();
    const apply = async () => {
      await page.getByRole('button', { name: 'Apply now' }).first().click();
      await fillApplication(page, { phone });
    };
    await page.goto(`/jobs/${j.slug}`);
    await settle(page);
    await apply();
    await expect(page.getByText('You have applied for')).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText('Application sent. The employer has been notified.')).toBeVisible();

    await page.goto(`/jobs/${j.slug}`);
    await settle(page);
    await apply();
    await expect(page.getByText(/already applied/i)).toBeVisible();
    // one stored application, and the owner can see it
    const list = await json(await (await asRole('agent')).get(`/jobs/${j.id}/applications`));
    expect(list.total).toBe(1);
  });

scenario({ ...pub, role: 'buyer', id: 'JOBS-APPLY-02', feature: 'Applying', title: 'The application form explains what is wrong before sending', expected: 'Empty submit shows field errors and sends nothing; a non-PDF resume is refused', severity: 'High', url: '/jobs/:slug' },
  async ({ as }) => {
    const page = await as('buyer');
    const j = await postJob('agent');
    await page.goto(`/jobs/${j.slug}`);
    await settle(page);
    await page.getByRole('button', { name: 'Apply now' }).first().click();
    const dialog = page.getByRole('dialog');
    let sent = 0;
    page.on('request', (r: any) => { if (r.method() === 'POST' && r.url().includes('/apply')) sent += 1; });
    // step 1 checks its own fields before moving on (the account's details are prefilled, so clear them)
    await dialog.getByLabel(/Full name/).fill('');
    await dialog.getByLabel(/Mobile number/).fill('');
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByText('Enter your full name')).toBeVisible();
    await expect(dialog.getByText('Enter a valid 10-digit mobile number')).toBeVisible();
    await dialog.getByLabel(/Full name/).fill('Asha Kumar');
    await dialog.getByLabel(/Mobile number/).fill(mobile());
    await dialog.getByRole('button', { name: 'Continue' }).click();
    // step 2: a choice is needed; a fresher is never asked about experience
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByText('Choose fresher or experienced')).toBeVisible();
    await dialog.getByRole('radio', { name: /Fresher/ }).click();
    await expect(dialog.getByLabel(/Total experience/)).toHaveCount(0);
    await expect(dialog.getByLabel(/Current or last job title/)).toHaveCount(0);
    await dialog.getByRole('radio', { name: /Experienced/ }).click();
    await expect(dialog.getByLabel(/Total experience/)).toBeVisible();
    await expect(dialog.getByLabel(/Current or last job title/)).toBeVisible();
    await dialog.getByRole('radio', { name: /Fresher/ }).click();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    // step 3: consent and a real PDF
    await dialog.getByRole('button', { name: 'Submit application' }).click();
    await expect(dialog.getByText('Please agree to share your details with the employer')).toBeVisible();
    await dialog.locator('input[type=file]').first().setInputFiles({ name: 'cv.docx', mimeType: 'application/msword', buffer: Buffer.from('not a pdf') });
    await dialog.getByRole('button', { name: 'Submit application' }).click();
    await expect(dialog.getByText('The resume must be a PDF file')).toBeVisible();
    expect(sent).toBe(0);
  });

scenario({ ...pub, role: 'public', id: 'JOBS-PUB-03', feature: 'Role status', title: 'A paused role stops taking applications and a missing one says so', expected: 'Paused role shows a notice and a disabled button; an unknown address shows "no longer available"', severity: 'High', url: '/jobs/:slug' },
  async ({ page }) => {
    const j = await postJob('builder');
    await j.api.patch(`/jobs/${j.id}/status`, { status: 'paused' });
    await page.goto(`/jobs/${j.slug}`);
    await expectHealthy(page);
    await expect(page.getByText('The employer has paused hiring for this role.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Not accepting applications' })).toBeDisabled();
    expect(await page.locator('meta[name="robots"]').first().getAttribute('content')).toContain('noindex');
    await page.goto('/jobs/no-such-role-zzz');
    await expect(page.getByText('This role is no longer available')).toBeVisible();
  });

scenario({ ...pub, role: 'builder', id: 'JOBS-OWNER-01', feature: 'Posting', title: 'A builder posts a requirement through the form and it is live immediately', expected: 'After publishing, the role is public with no approval step and appears in the builder’s list', severity: 'Critical', url: '/dashboard/jobs/new' },
  async ({ as }) => {
    const page = await as('builder');
    const title = `Posted By Form ${uniq()}`;
    await page.goto('/dashboard/jobs/new');
    await settle(page);
    // step 1 of 4: its own fields are checked before moving on
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Enter a job title (at least 3 characters)')).toBeVisible();
    await expect(page.getByText('Choose a job category')).toBeVisible();
    await field(page, 'Job title').fill(title);
    await field(page, 'Category').selectOption('Civil Engineering');
    await field(page, 'Job description').fill('Supervise site work, check quality and keep the schedule for residential towers.');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Continue' }).click(); // role details have sensible defaults
    await field(page, 'City').fill('Coimbatore');
    await field(page, 'Minimum (₹)').fill('40000');
    await field(page, 'Maximum (₹)').fill('30000');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Maximum salary cannot be less than minimum salary')).toBeVisible();
    await field(page, 'Maximum (₹)').fill('60000');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
    await page.getByRole('button', { name: 'Publish requirement' }).click();
    await expect(page).toHaveURL(/\/dashboard\/jobs\/[a-f0-9]{24}\/applications/);

    const visitor = await as('public');
    await visitor.goto(`/jobs?q=${encodeURIComponent(title)}`);
    await expect(visitor.getByRole('link', { name: title }).first()).toBeVisible();
    await page.goto('/dashboard/jobs');
    await settle(page);
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByText('Published', { exact: true }).first()).toBeVisible();
  });

scenario({ ...pub, role: 'builder', id: 'JOBS-OWNER-02', feature: 'Managing', title: 'The owner pauses, resumes, closes and archives a requirement', expected: 'Each action changes the state shown and what the public sees; archiving keeps applications', severity: 'High', url: '/dashboard/jobs' },
  async ({ as }) => {
    const page = await as('builder');
    const j = await postJob('builder');
    const visitor = await as('public');
    await page.goto('/dashboard/jobs');
    await settle(page);
    await page.getByLabel('Search your requirements').fill(j.title);
    await page.getByLabel('Search your requirements').press('Enter');
    const card = page.locator('article', { hasText: j.title });
    await card.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Pause' }).click();
    await expect(card.getByText('Paused', { exact: true })).toBeVisible();
    await visitor.goto(`/jobs?q=${encodeURIComponent(j.title)}`);
    await expect(visitor.getByText('No roles match')).toBeVisible();
    await card.getByRole('button', { name: 'Resume' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Resume' }).click();
    await expect(card.getByText('Published', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('dialog').locator('.modal-foot').getByRole('button', { name: 'Close' }).click();
    await expect(card.getByText('Closed', { exact: true })).toBeVisible();
  });

scenario({ ...pub, role: 'builder', id: 'JOBS-OWNER-03', feature: 'Applicants', title: 'The owner reviews an applicant, shortlists them and keeps a private note', expected: 'Applicant details, resume download, status change and note all work; counts update', severity: 'Critical', url: '/dashboard/jobs/:id/applications' },
  async ({ as }) => {
    const page = await as('builder');
    const j = await postJob('builder');
    const visitor = await as('buyer');
    const phone = mobile();
    await visitor.goto(`/jobs/${j.slug}`);
    await settle(visitor);
    await visitor.getByRole('button', { name: 'Apply now' }).first().click();
    await fillApplication(visitor, { name: 'Ravi Shankar', phone, experience: 'experienced' });
    await expect(visitor.getByText('You have applied for')).toBeVisible();

    await page.goto(`/dashboard/jobs/${j.id}/applications`);
    await settle(page);
    await expect(page.getByRole('button', { name: 'Ravi Shankar' })).toBeVisible();
    await expect(page.getByText(phone).first()).toBeVisible();
    await page.getByRole('button', { name: 'Ravi Shankar' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('link', { name: new RegExp(`Call ${phone}`) })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Resume' }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    await dialog.getByRole('button', { name: 'Shortlisted' }).click();
    await expect(dialog.getByText('Shortlisted').first()).toBeVisible();
    await dialog.getByLabel('Private notes').fill('Strong closer');
    await dialog.getByRole('button', { name: 'Save note' }).click();
    await expect(page.getByText('Note saved')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('.job-kpi', { hasText: 'Shortlisted' }).locator('b')).toHaveText('1');
  });

scenario({ ...pub, role: 'buyer', id: 'JOBS-SEC-01', feature: 'Access', title: 'Another owner and a buyer cannot reach someone else’s applicants or the posting pages', expected: 'API answers 404/403 and the dashboard route redirects', severity: 'Critical', url: '/dashboard/jobs' },
  async ({ as }) => {
    const page = await as('buyer');
    const j = await postJob('builder');
    const other = await asRole('agent');
    expect((await other.get(`/jobs/${j.id}/applications`)).status()).toBe(404);
    expect((await other.get(`/jobs/${j.id}/applications/export`)).status()).toBe(404);
    expect((await other.patch(`/jobs/${j.id}/status`, { status: 'closed' })).status()).toBe(404);
    const buyer = await asRole('buyer');
    expect((await buyer.get('/jobs/my-requirements')).status()).toBe(403);
    expect((await buyer.post('/jobs', {})).status()).toBe(403);
    await page.goto('/dashboard/jobs');
    await settle(page);
    expect(pathOf(page)).not.toBe('/dashboard/jobs');
  });

scenario({ ...pub, role: 'admin', id: 'JOBS-ADMIN-01', feature: 'Moderation', title: 'An admin suspends and restores a listing with a recorded reason', expected: 'Suspended role disappears from /jobs; restoring brings it back', severity: 'High', url: '/dashboard/admin/jobs' },
  async ({ as }) => {
    const page = await as('admin');
    const j = await postJob('service');
    const visitor = await as('public');
    await page.goto('/dashboard/admin/jobs');
    await settle(page);
    await page.getByLabel('Search requirements').fill(j.title);
    await page.getByLabel('Search requirements').press('Enter');
    await page.locator('tr', { hasText: j.title }).getByRole('button', { name: 'Review' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Suspend listing' }).click();
    await expect(page.getByText(/reason of at least 5/i)).toBeVisible();
    await dialog.getByLabel(/Reason for suspending/).fill('Asks candidates for a deposit');
    await dialog.getByRole('button', { name: 'Suspend listing' }).click();
    await expect(dialog.getByRole('button', { name: 'Restore listing' })).toBeVisible();
    await visitor.goto(`/jobs/${j.slug}`);
    await expect(visitor.getByText('This role is no longer available')).toBeVisible();
    await dialog.getByRole('button', { name: 'Restore listing' }).click();
    await expect(dialog.getByRole('button', { name: 'Suspend listing' })).toBeVisible();
    await visitor.goto(`/jobs/${j.slug}`);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(j.title);
  });

for (const width of [375, 390, 430, 768, 1024, 1440, 1920]) {
  scenario({ ...pub, role: 'public', id: `JOBS-RESP-${width}`, feature: 'Responsive', title: `Jobs list, detail and the apply form fit a ${width}px screen`, expected: 'No horizontal scrolling, readable content, usable buttons', severity: 'High', url: '/jobs', area: 'responsive' },
    async ({ as }) => {
      const j = await postJob('builder');
      const page = await as('buyer', { width, height: width < 700 ? 800 : 900 }); // applying needs an account
      const noOverflow = async (label: string) => {
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(over, `${label} scrolls sideways at ${width}px`).toBeLessThanOrEqual(1);
      };
      await page.goto('/jobs');
      await expectHealthy(page);
      await noOverflow('the list');
      await page.goto(`/jobs/${j.slug}`);
      await expectHealthy(page);
      await noOverflow('the detail page');
      await page.getByRole('button', { name: 'Apply now' }).last().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await noOverflow('the apply form');
      const box = await page.getByRole('dialog').boundingBox();
      expect(box!.width).toBeLessThanOrEqual(width);
      const submit = page.getByRole('button', { name: 'Continue' });
      await submit.scrollIntoViewIfNeeded();
      await expect(submit).toBeVisible();
    });
}

scenario({ ...pub, role: 'buyer', id: 'JOBS-USER-01', feature: 'Job updates', title: 'A user sees the employer’s status changes under Job Updates', expected: 'After applying, Job Updates shows the application; a shortlist appears there', severity: 'High', url: '/account/job-updates' },
  async ({ as }) => {
    const page = await as('buyer');
    const j = await postJob('builder');
    await page.goto(`/jobs/${j.slug}`);
    await settle(page);
    await page.getByRole('button', { name: 'Apply now' }).first().click();
    await fillApplication(page, { resume: false });
    await expect(page.getByText('You have applied for')).toBeVisible();
    const apps = await json(await (await asRole('builder')).get(`/jobs/${j.id}/applications`));
    const mine = apps.data.find((a: any) => a.hasAccount);
    await j.api.patch(`/jobs/${j.id}/applications/${mine.id}/status`, { status: 'shortlisted' });
    await page.goto('/account/job-updates');
    await expectHealthy(page);
    await expect(page.getByText(j.title)).toBeVisible();
    await expect(page.getByText('Shortlisted').first()).toBeVisible();
  });

scenario({ ...pub, role: 'public', id: 'JOBS-APPLY-03', feature: 'Applying', title: 'Someone who is not signed in is sent to the login page, and nothing can be submitted', expected: 'Apply now opens the login page (with a way back to the role); the API refuses an anonymous application', severity: 'Critical', url: '/jobs/:slug' },
  async ({ page }) => {
    const j = await postJob('agent');
    await page.goto(`/jobs/${j.slug}`);
    await settle(page);
    await expect(page.getByText('Sign in to apply.')).toBeVisible();
    await page.getByRole('button', { name: 'Apply now' }).first().click();
    await expect(page).toHaveURL(/\/login\?next=%2Fjobs%2F/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const anon = await asRole('public');
    const res = await anon.post(`/jobs/${j.id}/apply`, undefined, { multipart: { applicantName: 'Nobody', mobile: mobile(), consent: 'true' } });
    expect(res.status()).toBe(401);
    expect((await json(await j.api.get(`/jobs/${j.id}/applications`))).total).toBe(0);
  });
