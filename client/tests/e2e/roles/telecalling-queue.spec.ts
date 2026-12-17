// Telecalling queue: the admin marks a listing as RNI-managed, a visitor
// enquires on it, the admin assigns the lead and the telecaller sees it. The
// chatbot's visit booking asks for consent before it can be sent.
import { test, expect, SIGNED_OUT } from '../fixtures';
import { authFile } from '../helpers/accounts';
import { asRole, asAccount, anonymous, json } from '../helpers/api';

test.use({ storageState: authFile('admin') });

const stamp = Date.now().toString().slice(-8);
const caller = { name: `QA Queue Caller ${stamp}`, email: `queue.${stamp}@qa.test`, phone: `97${stamp}`, superfone_phone: `98${stamp}` };
// the same value the test API is started with (setup/start-api.mjs); not a real secret
const WEBHOOK = { headers: { Authorization: 'Bearer e2e-webhook-secret-not-real-000000' } };
const customer = { name: `QA Customer ${stamp}`, phone: `96${stamp}` };
const PASSWORD = 'Fresh#Passw0rd9';

test('listing switch, enquiry, queue, assignment and the telecaller view', async ({ page, browser }, testInfo) => {
  test.setTimeout(150_000);
  const admin = await asRole('admin');
  const made = await json(await admin.post('/telecalling/employees', caller));
  const first = await asAccount(caller.email, made.meta.temporaryPassword);
  expect((await first.put('/auth/password', { current_password: made.meta.temporaryPassword, new_password: PASSWORD })).status()).toBe(200);
  const property = (await json(await admin.get('/properties?limit=1'))).data[0];

  // working hours are edited on the team page
  await page.goto('/dashboard/admin/telecalling/team');
  await page.getByRole('button', { name: `Edit ${caller.name}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Sun').check();
  await dialog.getByLabel('Starts').fill('00:00');
  await dialog.getByLabel('Ends').fill('23:59');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('link', { name: 'Managed listings' }).click();
  await page.getByLabel('Search listings').fill(property.title);
  await page.getByLabel('Search listings').press('Enter');
  const toggle = page.getByRole('switch', { name: `RNI manages ${property.title}` }).first();
  if (!(await toggle.isChecked())) await toggle.click();
  await expect(toggle).toBeChecked();
  await testInfo.attach('listings', { body: await page.screenshot(), contentType: 'image/png' });

  const visitorContext = await browser.newContext({ storageState: SIGNED_OUT });
  const visitor = await visitorContext.newPage();
  await visitor.goto(`/property/${property.slug}`, { waitUntil: 'domcontentloaded' });
  const form = visitor.locator('form').filter({ has: visitor.getByRole('button', { name: 'Send Enquiry' }) }).first();
  await form.getByLabel('Your name').fill(customer.name);
  await form.getByLabel('Mobile number').fill(customer.phone);
  await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: 'Send Enquiry' }).click();
  await expect(visitor.getByRole('heading', { name: 'Enquiry sent!' })).toBeVisible();

  await page.getByRole('link', { name: 'Lead queue' }).click();
  const row = page.getByRole('row', { name: new RegExp(customer.name) });
  await expect(row).toContainText('Unassigned');
  await expect(row).toContainText(property.title);
  await page.getByRole('checkbox', { name: `Select ${customer.name}` }).check();
  await page.getByLabel('Give selected leads to').selectOption({ label: caller.name });
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(row).toContainText(caller.name);
  await expect(row).toContainText('Assigned');
  await row.getByRole('button', { name: 'History' }).click();
  await expect(page.getByRole('dialog')).toContainText(`Assigned by hand to ${caller.name}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await testInfo.attach('queue', { body: await page.screenshot(), contentType: 'image/png' });

  const session = await asAccount(caller.email, PASSWORD);
  const staffContext = await browser.newContext({ storageState: SIGNED_OUT, viewport: { width: 390, height: 844 } });
  const staff = await staffContext.newPage();
  await staff.goto('/staff/login', { waitUntil: 'domcontentloaded' });
  await staff.getByLabel('Work email').fill(caller.email);
  await staff.getByPlaceholder('Your password').fill(PASSWORD);
  await staff.getByRole('button', { name: /sign in/i }).click();
  await expect(staff.getByRole('heading', { name: 'My workspace' })).toBeVisible();
  await staff.goto('/dashboard/telecalling/leads', { waitUntil: 'domcontentloaded' });
  await expect(staff.getByRole('heading', { name: 'My leads (1)' })).toBeVisible();

  // the telecaller works the lead
  await staff.getByRole('link', { name: new RegExp(customer.name) }).click();
  await expect(staff.getByRole('link', { name: customer.phone })).toBeVisible();
  const call = staff.getByRole('form', { name: 'Record a call' });
  await call.getByLabel('What happened').selectOption('interested');
  await call.getByLabel('Call note').fill('Wants a weekend visit');
  await call.getByRole('button', { name: 'Save call' }).click();
  await expect(staff.getByText('Call recorded: interested: Wants a weekend visit')).toBeVisible();
  const change = staff.getByRole('form', { name: 'Change status' });
  await change.getByLabel('New status').selectOption('interested');
  await change.getByRole('button', { name: 'Update status' }).click();
  await expect(staff.getByText('assigned → interested')).toBeVisible();
  const followUp = staff.getByRole('form', { name: 'Follow-up' });
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await followUp.getByLabel('Date and time').fill(`${tomorrow.toISOString().slice(0, 10)}T10:30`);
  await followUp.getByRole('button', { name: 'Schedule follow-up' }).click();
  await expect(followUp.getByRole('button', { name: 'Reschedule' })).toBeVisible();
  const note = staff.getByRole('form', { name: 'Add a note' });
  await note.getByLabel('Note').fill('Prefers Tamil');
  await note.getByRole('button', { name: 'Save note' }).click();
  await expect(staff.getByText('Prefers Tamil')).toBeVisible();

  // click-to-call (a stand-in answers for Superfone), then Superfone's events
  await staff.getByRole('button', { name: 'Call with Superfone' }).click();
  await expect(staff.getByText('Not confirmed by Superfone')).toBeVisible();
  const start = new Date();
  const event = {
    event: 'ALL_CALLS', cdr_id: Number(stamp), cdr_uuid: `e2e-${stamp}`, cdr_request_uuid: null,
    cdr_phone: `+91${customer.phone}`, staff_phone: `+91${caller.superfone_phone}`, cdr_call_type: 'OUTBOUND',
    cdr_disposition: 'ANSWER', cdr_duration: 75, cdr_start: start.toISOString(),
  };
  const superfone = await anonymous();
  expect((await superfone.post('/webhooks/superfone', event)).status()).toBe(401);
  expect((await superfone.post('/webhooks/superfone', event, WEBHOOK)).status()).toBe(200);
  expect((await superfone.post('/webhooks/superfone', {
    ...event, event: 'CDR_RECORDING_AVAILABLE', cdr_recording_url: 'https://recordings.invalid/e2e.mp3',
    cdr_recording_url_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  }, WEBHOOK)).status()).toBe(200);
  await expect(async () => {
    await staff.getByRole('button', { name: 'Refresh' }).click();
    await expect(staff.getByText('Answered, 1:15')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await testInfo.attach('lead-detail', { body: await staff.screenshot({ fullPage: true }), contentType: 'image/png' });
  await superfone.dispose();

  // the admin sees the call and can ask for its recording
  await page.reload();
  await row.getByRole('button', { name: 'History' }).click();
  const history = page.getByRole('dialog');
  await expect(history).toContainText('Answered, 1:15');
  await history.getByRole('button', { name: 'Play recording' }).click();
  await expect(history.locator('audio')).toHaveAttribute('src', 'https://recordings.invalid/e2e.mp3');
  await testInfo.attach('calls-admin', { body: await page.screenshot(), contentType: 'image/png' });
  await history.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Calls with no lead' }).click();
  await expect(page.getByRole('dialog')).toContainText('belongs to a lead');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();


  for (const [path, heading] of [['followups', 'Follow-ups'], ['calls', 'My calls (2)'], ['', 'My workspace']]) {
    await staff.goto(`/dashboard/telecalling/${path}`, { waitUntil: 'domcontentloaded' });
    await expect(staff.getByRole('heading', { name: heading })).toBeVisible();
    expect(await staff.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
  expect(await staff.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await testInfo.attach('workspace', { body: await staff.screenshot(), contentType: 'image/png' });

  // the telecaller's own figures, at phone width
  await staff.goto('/dashboard/telecalling/performance', { waitUntil: 'domcontentloaded' });
  await expect(staff.getByRole('heading', { name: 'My performance' })).toBeVisible();
  await expect(staff.locator('[data-stat="Total calls"]')).toContainText('2');
  await expect(staff.locator('[data-stat="Contacted"]')).toContainText('1 confirmed by phone');
  expect(await staff.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await testInfo.attach('my-performance', { body: await staff.screenshot({ fullPage: true }), contentType: 'image/png' });
  await session.dispose();

  // the admin's dashboard, the employee's page and a download
  await page.goto('/dashboard/admin/telecalling');
  await expect(page.getByRole('heading', { name: 'Telecalling performance' })).toBeVisible();
  const performer = page.getByRole('row', { name: new RegExp(caller.name) });
  await expect(performer).toContainText('1:15');
  await testInfo.attach('dashboard', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^rni-telecalling-team-.*\.csv$/);
  await performer.getByRole('link', { name: caller.name }).click();
  await expect(page.getByRole('heading', { name: caller.name })).toBeVisible();
  await expect(page.locator('[data-stat="Assigned"]')).toContainText('1');
  await page.getByRole('button', { name: `History of ${customer.name}` }).click();
  await expect(page.getByRole('dialog')).toContainText('Prefers Tamil');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await testInfo.attach('employee', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ['/dashboard/admin/telecalling', new URL(page.url()).pathname]) {
    await page.goto(url);
    await expect(page.locator('[data-stat]').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), url).toBeLessThanOrEqual(0);
    await testInfo.attach('admin-phone', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/dashboard/admin/telecalling/leads');

  // the chatbot's visit booking cannot be sent without consent
  await visitor.goto(`/property/${property.slug}`, { waitUntil: 'domcontentloaded' });
  await visitor.getByRole('button', { name: 'Open RNI Assistant' }).click({ force: true });
  await visitor.getByRole('button', { name: 'Visit', exact: true }).click();
  const bot = visitor.getByRole('dialog', { name: 'RNI Assistant' });
  await bot.locator('.flow-option').nth(1).click();
  await bot.locator('.flow-times .flow-option').first().click();
  await bot.locator('.flow-input input').fill('QA Visit Customer');
  await bot.getByRole('button', { name: 'Next' }).click();
  await bot.locator('.flow-input input').fill(`95${stamp}`);
  await bot.getByRole('button', { name: 'Next' }).click();
  await bot.getByRole('button', { name: 'Skip' }).click();
  const send = bot.getByRole('button', { name: 'Request visit' });
  await expect(send).toBeDisabled();
  await bot.getByRole('checkbox').check();
  await send.click();
  await expect(bot.locator('.flow-done')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('row', { name: /QA Visit Customer/ }).first()).toContainText('Chatbot');

  // terminating the telecaller hands their open lead to a colleague
  const colleague = { name: `QA Colleague ${stamp}`, email: `colleague.${stamp}@qa.test`, phone: `94${stamp}` };
  const added = await json(await admin.post('/telecalling/employees', colleague));
  const second = await asAccount(colleague.email, added.meta.temporaryPassword);
  expect((await second.put('/auth/password', { current_password: added.meta.temporaryPassword, new_password: PASSWORD })).status()).toBe(200);
  expect((await admin.put(`/telecalling/employees/${added.data.id}`, { working_days: [0, 1, 2, 3, 4, 5, 6], work_start: '00:00', work_end: '23:59' })).status()).toBe(200);
  await page.goto('/dashboard/admin/telecalling/team');
  const leaver = page.getByRole('row', { name: new RegExp(caller.name) });
  await leaver.getByRole('button', { name: 'Terminate' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm).toContainText('Their 1 open lead(s)');
  await confirm.getByLabel('Reason').fill('QA check');
  await testInfo.attach('terminate', { body: await page.screenshot(), contentType: 'image/png' });
  await confirm.getByRole('button', { name: 'Terminate' }).click();
  await expect(page.getByText('1 lead(s) handed to other telecallers')).toBeVisible();
  await expect(leaver).toContainText('Terminated');
  await page.getByRole('link', { name: 'Lead queue' }).click();
  await expect(page.getByRole('row', { name: new RegExp(customer.name) })).not.toContainText(caller.name);
  await second.dispose();
  await visitorContext.close();
  await staffContext.close();
  await first.dispose();
  await admin.dispose();
});
