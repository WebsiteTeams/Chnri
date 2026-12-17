// Phase 4: authentication, for every role separately and for the visitor.
import { scenario, expect, test } from '../helpers/scenario';
import { LOGIN_ROLES, QA, ROLES, PASSWORD, FRESH_PASSWORD, authFile, type RoleKey } from '../helpers/accounts';
import { loginThroughForm, expectHealthy, pathOf, settle } from '../helpers/page';
import { Api, anonymous, asAccount, asRole, login, json, tokenOf } from '../helpers/api';
import { API_URL } from '../helpers/env';
import { request } from '@playwright/test';
import { registerFresh } from '../helpers/fresh';

const prefix = (r: RoleKey) => r.toUpperCase().replace('RENTAL-', 'RENTAL-');
const tabFor = (r: RoleKey) => (r === 'rental-owner' ? 'owner' : ['owner', 'agent', 'builder', 'service'].includes(r) ? r : 'buyer');
const staffForm = (r: RoleKey) => r === 'admin' || r === 'employee';
const loginUrl = (r: RoleKey) => (staffForm(r) ? '/staff/login' : `/login?role=${tabFor(r)}`);
const secured = (r: RoleKey) => (r === 'employee' ? '/staff' : r === 'buyer' || r.startsWith('rental-') ? '/account/enquiries' : '/dashboard');

async function signIn(page: any, r: RoleKey, password = ROLES[r].password || PASSWORD) {
  await page.goto(loginUrl(r));
  if (staffForm(r)) { // staff and admins have their own sign-in page
    await page.getByPlaceholder('name@company.com').fill(ROLES[r].email!);
    await page.getByPlaceholder('Your password').fill(password);
    await page.locator('form').getByRole('button', { name: /^Sign in/ }).click();
    return;
  }
  await page.getByPlaceholder('you@example.com').fill(ROLES[r].email!);
  await page.getByPlaceholder('Enter your password').fill(password);
  await page.locator('form').getByRole('button', { name: /^Login/ }).click();
}

for (const r of LOGIN_ROLES) {
  const P = `AUTH-${prefix(r)}`;
  const base = { role: r, feature: 'Authentication', area: 'auth' };
  const home = ROLES[r].home;

  scenario({ ...base, id: `${P}-01`, title: 'Valid login', expected: `Signing in with correct details lands on ${home} and keeps the person signed in`, severity: 'Critical', cross: r === 'owner' || r === 'admin', url: loginUrl(r) },
    async ({ page }) => {
      await signIn(page, r);
      // an admin signing in on the staff page goes straight to the admin dashboard
      await page.waitForURL((u) => u.pathname === home || (r === 'admin' && u.pathname === ROLES[r].dashboard), { timeout: 20_000 });
      await settle(page);
      expect(await page.evaluate(() => localStorage.getItem('rni_token'))).toBeTruthy();
      await expect(page.locator('.usermenu-btn').first()).toBeVisible();
    });

  scenario({ ...base, id: `${P}-02`, title: 'Wrong password is refused', expected: 'An error is shown, the page stays on /login, no session is created', severity: 'Critical', url: loginUrl(r) },
    async ({ page }) => {
      await signIn(page, r, 'Wrong-Password-1!');
      await expect(page.getByText(/Incorrect email \/ mobile number or password/)).toBeVisible();
      expect(pathOf(page)).toBe(staffForm(r) ? '/staff/login' : '/login');
      expect(await page.evaluate(() => localStorage.getItem('rni_token'))).toBeNull();
    });

  if (['owner', 'agent', 'builder', 'service', 'buyer'].includes(r)) {
    const wrongTab = r === 'owner' ? 'agent' : 'owner';
    scenario({ ...base, id: `${P}-03`, title: 'Wrong account-type tab still signs in to the right place', expected: `Using the ${wrongTab} tab for a ${r} account moves to the right tab and signs in, landing on ${home}`, severity: 'Medium', url: `/login?role=${wrongTab}` },
      async ({ page }) => {
        await page.goto(`/login?role=${wrongTab}`);
        await page.getByPlaceholder('you@example.com').fill(ROLES[r].email!);
        await page.getByPlaceholder('Enter your password').fill(ROLES[r].password || PASSWORD);
        await page.locator('form').getByRole('button', { name: /^Login/ }).click();
        await page.waitForURL((u) => u.pathname === home, { timeout: 20_000 });
        expect(await page.evaluate(() => localStorage.getItem('rni_token'))).toBeTruthy();
      });
  }

  if (staffForm(r)) {
    scenario({ ...base, id: `${P}-03`, title: 'Staff on the customer login are pointed to the staff page', expected: `A ${r} account on the customer login is not signed in; the error offers a link to the separate Staff / Admin login`, severity: 'Medium', url: '/login' },
      async ({ page }) => {
        await page.goto('/login?role=buyer');
        await page.getByPlaceholder('you@example.com').fill(ROLES[r].email!);
        await page.getByPlaceholder('Enter your password').fill(ROLES[r].password || PASSWORD);
        await page.locator('form').getByRole('button', { name: /^Login/ }).click();
        const link = page.getByRole('link', { name: 'Go to the Staff / Admin login' });
        await expect(link).toBeVisible();
        await link.click();
        await page.waitForURL(/\/staff\/login/);
        expect(await page.evaluate(() => localStorage.getItem('rni_token'))).toBeNull();
      });
  }

  test.describe(`${r} session`, () => {
    test.use({ storageState: authFile(r) });
    scenario({ ...base, id: `${P}-04`, title: 'Session persists after refresh', expected: 'After a page refresh the person is still signed in', severity: 'High', url: secured(r) },
      async ({ page }) => {
        await page.goto(secured(r));
        await expectHealthy(page);
        await page.reload();
        await expectHealthy(page);
        expect(pathOf(page)).toBe(secured(r));
        await expect(page.locator('.usermenu-btn').first()).toBeVisible();
      });

    scenario({ ...base, id: `${P}-05`, title: 'Logout, direct address and Back', expected: 'After logout the protected address asks for sign-in, and Back does not bring the page back', severity: 'Critical', url: secured(r) },
      async ({ page }) => {
        await page.goto(secured(r));
        await expectHealthy(page);
        await page.locator('.usermenu-btn').first().click();
        await page.getByRole('button', { name: /Log out|Sign out/ }).click();
        await page.waitForFunction(() => !localStorage.getItem('rni_token'));
        await page.goto(secured(r));
        await page.waitForURL(/\/(staff\/)?login/);
        await page.goBack();
        await settle(page);
        expect(await page.evaluate(() => localStorage.getItem('rni_token'))).toBeNull();
        await expect(page.locator('aside.app-sidebar')).toHaveCount(0);
      });
  });
}

/* ---------------------------------------------------------------- visitor */
const pub = { role: 'public' as RoleKey, feature: 'Authentication', area: 'auth' };

scenario({ ...pub, id: 'AUTH-PUB-01', title: 'Empty fields', expected: 'Submitting an empty login form does not sign in and marks the fields as required', severity: 'Medium', cross: true, url: '/login' },
  async ({ page }) => {
    await page.goto('/login');
    await page.locator('form').getByRole('button', { name: /^Login/ }).click();
    expect(pathOf(page)).toBe('/login');
    expect(await page.getByPlaceholder('you@example.com').evaluate((e: HTMLInputElement) => e.validity.valueMissing)).toBe(true);
    expect(await page.getByPlaceholder('Enter your password').evaluate((e: HTMLInputElement) => e.validity.valueMissing)).toBe(true);
  });

scenario({ ...pub, id: 'AUTH-PUB-02', title: 'Unknown email', expected: 'The same message as a wrong password, so nobody can tell which emails are registered', severity: 'High', url: '/login' },
  async ({ page }) => {
    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill('nobody-here@qa.test');
    await page.getByPlaceholder('Enter your password').fill('Whatever-123');
    await page.locator('form').getByRole('button', { name: /^Login/ }).click();
    await expect(page.getByText('Incorrect email / mobile number or password')).toBeVisible();
  });

scenario({ ...pub, id: 'AUTH-PUB-03', title: 'Password visibility toggle', expected: 'The eye button shows and hides the typed password', severity: 'Low', url: '/login' },
  async ({ page }) => {
    await page.goto('/login');
    const box = page.getByPlaceholder('Enter your password');
    await box.fill('secret-value');
    await expect(box).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(box).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(box).toHaveAttribute('type', 'password');
  });

for (const [i, [path, expectUrl]] of ([['/dashboard', /\/login\?next=%2Fdashboard/], ['/dashboard/admin/users', /\/login\?next=/], ['/rentals', /\/login\?next=%2Frentals/], ['/account/enquiries', /\/login\?next=/], ['/staff', /\/staff\/login/]] as [string, RegExp][]).entries()) {
  scenario({ ...pub, id: `AUTH-PUB-04${'abcde'[i]}`, title: `Protected address without sign-in: ${path}`, expected: 'The visitor is sent to the sign-in page', severity: 'Critical', url: path },
    async ({ page }) => {
      await page.goto(path);
      await page.waitForURL(expectUrl);
      await expect(page.locator('aside.app-sidebar')).toHaveCount(0);
    });
}

scenario({ ...pub, id: 'AUTH-PUB-05', title: 'Expired or invalid session', expected: 'A stale token is cleared and the visitor is sent to /login with an "expired" message', severity: 'High', url: '/dashboard' },
  async ({ page }) => {
    await page.goto('/about');
    await page.evaluate(() => localStorage.setItem('rni_token', 'not-a-real-token'));
    await page.goto('/dashboard');
    await page.waitForURL(/\/login\?expired=1/); // the app lands on /login first, then reloads with the message
    await page.waitForLoadState('load');
    expect(await page.evaluate(() => localStorage.getItem('rni_token'))).toBeNull();
  });

scenario({ ...pub, id: 'AUTH-PUB-06', title: 'Suspended account', expected: 'Sign-in is refused with "suspended"', severity: 'Critical', url: '/login' },
  async ({ page }) => {
    await page.goto('/login?role=owner');
    await page.getByPlaceholder('you@example.com').fill(QA.suspendedOwner.email);
    await page.getByPlaceholder('Enter your password').fill(PASSWORD);
    await page.locator('form').getByRole('button', { name: /^Login/ }).click();
    await expect(page.getByText(/suspended/i)).toBeVisible();
    expect(pathOf(page)).toBe('/login');
  });

scenario({ ...pub, id: 'AUTH-PUB-07', title: 'Pending account', expected: 'Sign-in works, the dashboard says "Under Verification" and posting a property is blocked', severity: 'High', url: '/dashboard' },
  async ({ page }) => {
    await page.goto('/login?role=owner');
    await page.getByPlaceholder('you@example.com').fill(QA.pendingOwner.email);
    await page.getByPlaceholder('Enter your password').fill(PASSWORD);
    await page.locator('form').getByRole('button', { name: /^Login/ }).click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByText('Under Verification').first()).toBeVisible();
    await page.goto('/dashboard/property/new');
    await expect(page.getByRole('heading', { name: 'Your account is under verification' })).toBeVisible();
    const api = await asAccount(QA.pendingOwner.email, PASSWORD);
    const res = await api.post('/properties', { title: 'QA-E2E pending owner listing', purpose: 'sale', property_type: 'apartment', price: 100, locality: 'Adyar', city: 'Chennai', built_up_area: 500 });
    expect(res.status(), 'the server must refuse a listing from a pending account').toBe(403);
  });

scenario({ ...pub, id: 'AUTH-PUB-08', title: 'Rejected account', expected: 'Sign-in works, the dashboard shows the account is not approved, and posting is refused by the server', severity: 'High', url: '/dashboard' },
  async ({ page }) => {
    await page.goto('/login?role=agent');
    await page.getByPlaceholder('you@example.com').fill(QA.rejectedAgent.email);
    await page.getByPlaceholder('Enter your password').fill(PASSWORD);
    await page.locator('form').getByRole('button', { name: /^Login/ }).click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByText(/not approved|rejected|declined/i).first()).toBeVisible();
    const api = await asAccount(QA.rejectedAgent.email, PASSWORD);
    const res = await api.post('/properties', { title: 'QA-E2E rejected agent listing', purpose: 'sale', property_type: 'apartment', price: 100, locality: 'Adyar', city: 'Chennai', built_up_area: 500 });
    expect(res.status()).toBe(403);
  });

scenario({ ...pub, id: 'AUTH-PUB-09', title: 'Employee on a temporary password', expected: 'Every staff page except the password page sends the employee to change it first; the API refuses everything else', severity: 'High', url: '/staff' },
  async ({ page }) => {
    await page.goto('/staff/login');
    await page.getByPlaceholder('name@company.com').fill(QA.staffTemp.email);
    await page.getByPlaceholder('Your password').fill(QA.staffTemp.password);
    await page.locator('form').getByRole('button', { name: /^Sign in/ }).click();
    await page.waitForURL(/\/staff\/profile\?first=1/);
    await page.goto('/staff/users');
    await page.waitForURL(/\/staff\/profile\?first=1/);
    const { body } = await login(QA.staffTemp.email, QA.staffTemp.password);
    const api = new Api(await request.newContext(), body.token);
    const res = await api.get('/admin/users');
    expect(res.status()).toBe(403);
    expect((await json(res)).code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

scenario({ ...pub, id: 'AUTH-PUB-10', title: 'Role switching through a forged token', expected: 'A token with a changed role or a bad signature is rejected (401); a real owner token cannot reach admin APIs', severity: 'Critical', url: '/api/admin/overview' },
  async () => {
    const ownerToken = tokenOf('owner');
    const [h, p, s] = ownerToken.split('.');
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    const forged = [h, Buffer.from(JSON.stringify({ ...payload, role: 'admin' })).toString('base64url'), s].join('.');
    const none = [Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'), Buffer.from(JSON.stringify({ ...payload, role: 'admin' })).toString('base64url'), ''].join('.');
    for (const t of [forged, none]) {
      const res = await new Api(await request.newContext(), t).get('/admin/overview');
      expect(res.status()).toBe(401);
    }
    expect((await (await asRole('owner')).get('/admin/overview')).status()).toBe(403);
  });

scenario({ ...pub, id: 'AUTH-PUB-11', title: 'Wrong account type through the API', expected: 'Naming the wrong role at sign-in is refused (403)', severity: 'Medium', url: '/api/auth/login' },
  async () => {
    const { res } = await login('owner@demo.com', PASSWORD);
    expect(res.status()).toBe(200);
    const ctx = await request.newContext();
    const bad = await ctx.post(`${API_URL}/auth/login`, { data: { email: 'owner@demo.com', password: PASSWORD, role: 'agent' } });
    expect(bad.status()).toBe(403);
  });

scenario({ ...pub, id: 'AUTH-PUB-12', title: 'Repeated wrong passwords on one account', expected: 'After 10 failures from different addresses the account is paused (429), even for the right password', severity: 'High', url: '/api/auth/login' },
  async () => {
    let last = 0;
    for (let i = 0; i < 10; i += 1) last = (await login(QA.throttle.email, 'Wrong-Password-1!', { 'X-Forwarded-For': `203.0.113.${i + 1}` })).res.status();
    expect(last).toBe(401);
    const right = await login(QA.throttle.email, PASSWORD, { 'X-Forwarded-For': '198.51.100.77' });
    expect(right.res.status(), 'the account should be paused for an address that never signed in').toBe(429);
  });

scenario({ ...pub, id: 'AUTH-PUB-13', title: 'Session survives only for the right person', expected: 'A token stays valid after a refresh and an old token stops working once the password changes', severity: 'High', url: '/api/auth/password' },
  async () => {
    const u = await registerFresh('buyer', 'session');
    const api = await asAccount(u.email, FRESH_PASSWORD);
    expect((await api.get('/auth/me')).status()).toBe(200);
    const changed = await api.put('/auth/password', { current_password: FRESH_PASSWORD, new_password: 'Changed-Pass-Harbor-9' });
    expect(changed.status(), await changed.text()).toBe(200);
    expect((await api.get('/auth/me')).status(), 'the old token must stop working').toBe(401);
    const again = await asAccount(u.email, 'Changed-Pass-Harbor-9');
    expect((await again.get('/auth/me')).status()).toBe(200);
    const back = await again.put('/auth/password', { current_password: 'Changed-Pass-Harbor-9', new_password: FRESH_PASSWORD });
    expect(back.status()).toBe(200);
  });

scenario({ ...pub, id: 'AUTH-PUB-14', feature: 'Accessibility of sign-in', title: 'Form fields have accessible names', expected: 'Each field of the sign-in form can be found by its label (screen readers announce the label)', severity: 'Medium', url: '/login' },
  async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByLabel('Email or mobile number'), 'the email field has no accessible name').toBeVisible({ timeout: 3000 });
    await expect(page.getByLabel('Password', { exact: false }).first(), 'the password field has no accessible name').toBeVisible({ timeout: 3000 });
  });
