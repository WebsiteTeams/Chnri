// The internal telecalling team: the admin adds a telecaller, the telecaller
// signs in on the staff page, replaces the temporary password and reaches only
// their own workspace, and the admin can end that access.
import { test, expect, SIGNED_OUT } from '../fixtures';
import { authFile } from '../helpers/accounts';

test.use({ storageState: authFile('admin') });

const stamp = Date.now().toString().slice(-8);
const caller = { name: `QA Caller ${stamp}`, email: `caller.${stamp}@qa.test`, phone: `98${stamp}` };
const NEW_PASSWORD = 'Fresh#Passw0rd9';

test('admin adds a telecaller, who signs in and is kept to their workspace; suspension ends it', async ({ page, browser }, testInfo) => {
  test.setTimeout(120_000);
  await page.goto('/dashboard/admin/telecalling/team');
  await expect(page.getByRole('heading', { name: 'Telecalling Team' })).toBeVisible();
  await page.getByRole('button', { name: 'Add telecaller' }).first().click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Full name').fill(caller.name);
  await form.getByLabel('Email').fill(caller.email);
  await form.getByLabel('Phone', { exact: false }).first().fill(caller.phone);
  await form.getByLabel('Superfone number').fill(caller.phone);
  await form.getByRole('button', { name: 'Add telecaller' }).click();
  const temporary = (await page.getByRole('dialog').locator('code').innerText()).trim();
  await page.getByRole('button', { name: 'Done' }).click();
  const row = page.getByRole('row', { name: new RegExp(caller.name) });
  await expect(row).toContainText('Invited');
  await testInfo.attach('team', { body: await page.screenshot(), contentType: 'image/png' });

  const context = await browser.newContext({ storageState: SIGNED_OUT });
  const staff = await context.newPage();
  await staff.goto('/staff/login');
  await staff.getByLabel('Work email').fill(caller.email);
  await staff.getByPlaceholder('Your password').fill(temporary);
  await staff.getByRole('button', { name: /sign in/i }).click();
  await staff.waitForURL('**/dashboard/profile');
  await staff.getByLabel('Current password').fill(temporary);
  await staff.getByLabel('New password', { exact: false }).first().fill(NEW_PASSWORD);
  const confirm = staff.getByLabel('Confirm', { exact: false });
  if (await confirm.count()) await confirm.first().fill(NEW_PASSWORD);
  await staff.getByRole('button', { name: /(change|update) password/i }).click();
  await expect(staff.getByText(/password updated|password changed/i).first()).toBeVisible();

  await staff.goto('/dashboard/telecalling');
  await expect(staff.getByRole('heading', { name: 'My workspace' })).toBeVisible();
  await staff.getByRole('button', { name: 'Available', exact: true }).click();
  await expect(staff.getByText('Your status: Available')).toBeVisible();
  await testInfo.attach('workspace', { body: await staff.screenshot(), contentType: 'image/png' });

  // everything else behind a sign-in brings them back
  for (const url of ['/dashboard', '/dashboard/leads', '/dashboard/admin/telecalling', '/rentals', '/account/enquiries']) {
    await staff.goto(url);
    await expect(staff, url).toHaveURL(/\/dashboard\/telecalling$/);
  }
  await staff.setViewportSize({ width: 390, height: 844 });
  await staff.reload(); // load at phone width, so the sidebar is not caught mid-slide
  await expect(staff.getByRole('heading', { name: 'My workspace' })).toBeVisible();
  expect(await staff.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await testInfo.attach('workspace-phone', { body: await staff.screenshot(), contentType: 'image/png' });

  await page.reload();
  await expect(row).toContainText('Active');
  await expect(row).toContainText('Available');
  await row.getByRole('button', { name: 'Suspend' }).click();
  await page.getByRole('dialog').getByLabel('Reason').fill('QA check');
  await page.getByRole('dialog').getByRole('button', { name: 'Suspend' }).click();
  await expect(row).toContainText('Suspended');

  await staff.reload();
  await expect(staff.getByRole('heading', { name: 'My workspace' })).toHaveCount(0);
  await context.close();
});
