// The dashboard and navigation tests every role with a sidebar gets. Each role's
// spec file calls this with its own expected sidebar, then adds its own features.
import { scenario, expect, test } from './scenario';
import { expectHealthy, logoutThroughMenu, pathOf, settle } from './page';
import { ROLES, type RoleKey } from './accounts';
import { asRole, json } from './api';
import { authFile } from './accounts';
import type { NavItem } from './navigation';

const SIDEBAR = 'aside.app-sidebar';

async function resolve(role: RoleKey, to: string) {
  if (!to.includes('{id}')) return to;
  const me = await json(await (await asRole(role)).get('/auth/me'));
  return to.replace('{id}', me.user.id);
}

export interface SuiteOptions {
  role: RoleKey;
  /** short id prefix, e.g. ADMIN */
  prefix: string;
  /** the page to start from and its top-bar title */
  start: string;
  title: string | RegExp;
  links: NavItem[];
  /** Firefox and WebKit run the dashboard-load test too */
  cross?: boolean;
  /** the text of the menu entry that signs out */
  signOut?: string;
  /** staff portal: the user menu offers 'Sign out' and no public profile */
  userMenu?: string[];
}

export function dashboardSuite(o: SuiteOptions) {
  const { role, prefix } = o;
  const base = { role, feature: 'Dashboard', area: 'dashboard' };
  test.use({ storageState: authFile(role) });

  scenario({ ...base, id: `${prefix}-DASH-01`, title: 'Dashboard loads after sign-in', expected: `Opening ${o.start} shows the ${ROLES[role].label} dashboard with content, no error`, severity: 'High', cross: o.cross, url: o.start },
    async ({ page }) => {
      await page.goto(o.start);
      await expectHealthy(page);
      expect(pathOf(page)).toBe(o.start);
      await expect(page.locator(SIDEBAR)).toBeVisible();
    });

  scenario({ ...base, id: `${prefix}-DASH-02`, title: 'Top bar title', expected: `The top bar names the portal (${o.title})`, severity: 'Low', url: o.start },
    async ({ page }) => {
      await page.goto(o.start);
      await expect(page.locator('header.app-topbar h1')).toHaveText(o.title);
    });

  scenario({ ...base, id: `${prefix}-DASH-03`, title: 'Sidebar shows exactly this role\'s links', expected: `The sidebar has ${o.links.length} links, the ones this role is allowed to use, and no others`, severity: 'High', url: o.start },
    async ({ page }) => {
      await page.goto(o.start);
      await expectHealthy(page);
      const want = await Promise.all(o.links.map((l) => resolve(role, l.to)));
      await expect(page.locator(`${SIDEBAR} nav a`).first()).toBeVisible();
      const got = await page.locator(`${SIDEBAR} nav a`).evaluateAll((els) => els.map((e) => e.getAttribute('href')));
      expect.soft(got.filter((h) => !want.includes(h!)), 'links shown that this role should not have').toEqual([]);
      expect.soft(want.filter((h) => !got.includes(h)), 'links missing').toEqual([]);
      // the visible words as well as the targets
      for (const l of o.links) {
        await expect.soft(page.locator(`${SIDEBAR} nav a[href="${await resolve(role, l.to)}"]`).first(), l.label).toContainText(l.label);
      }
    });

  scenario({ ...base, id: `${prefix}-DASH-04`, title: 'Header: profile menu', expected: 'The profile menu opens and offers sign-out', severity: 'Medium', url: o.start },
    async ({ page }) => {
      await page.goto(o.start);
      await page.locator('.usermenu-btn').first().click();
      const menu = page.locator('.usermenu .dropdown');
      await expect(menu).toBeVisible();
      for (const item of o.userMenu || ['Dashboard', 'Public Profile', 'Account Settings', 'Log out']) {
        await expect.soft(menu.getByText(item, { exact: false }).first(), item).toBeVisible();
      }
    });

  scenario({ ...base, id: `${prefix}-DASH-05`, title: 'Header: notification area', expected: 'The notification bell opens a panel (a list or an empty message)', severity: 'Low', url: o.start },
    async ({ page }) => {
      await page.goto(o.start);
      await page.getByRole('button', { name: /^Notifications/ }).click();
      await expect(page.locator('.notif-panel')).toBeVisible();
    });

  scenario({ ...base, id: `${prefix}-DASH-06`, title: 'Sign out ends the session', expected: 'After signing out the dashboard address sends the visitor to sign in, and Back does not reopen it', severity: 'Critical', url: o.start },
    async ({ page }) => {
      await page.goto(o.start);
      await expectHealthy(page);
      await page.locator('.usermenu-btn').first().click();
      await page.getByRole('button', { name: new RegExp(o.signOut || 'Log out') }).click();
      await page.waitForURL((u) => !u.pathname.startsWith('/dashboard') || u.pathname === '/');
      await page.goto(o.start);
      await expect(page).not.toHaveURL(new RegExp(`${o.start.replace(/\//g, '\\/')}$`));
      await page.goBack();
      await settle(page);
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => localStorage.getItem('rni_token'))).toBeNull();
      await expect(page.locator(`${SIDEBAR}`)).toHaveCount(0);
    });

  // every navigation item, one at a time
  o.links.forEach((link, i) => {
    const n = String(i + 1).padStart(2, '0');
    const nav = { role, feature: `Navigation: ${link.label}`, url: link.to, area: 'navigation' };
    scenario({ ...nav, id: `${prefix}-NAV-${n}A`, title: 'Click opens the right page', expected: `Clicking "${link.label}" opens ${link.to} with content, the link marked active`, severity: 'High' },
      async ({ page }) => {
        const to = await resolve(role, link.to);
        await page.goto(o.start);
        await expectHealthy(page);
        await page.locator(`${SIDEBAR} nav a[href="${to}"]`).first().click();
        await page.waitForURL((u) => u.pathname === to);
        await expectHealthy(page);
        if (link.shell !== false) {
          await expect(page.locator(`${SIDEBAR} nav a[href="${to}"]`).first()).toHaveClass(/active/);
          await expect(page.locator(SIDEBAR)).toBeVisible();
        }
      });

    scenario({ ...nav, id: `${prefix}-NAV-${n}B`, title: 'Back, forward, refresh and direct address', expected: `Back and forward move between pages, refresh and a direct visit to ${link.to} keep the person signed in on that page`, severity: 'Medium' },
      async ({ page }) => {
        const to = await resolve(role, link.to);
        await page.goto(o.start);
        await expectHealthy(page);
        if (to !== o.start) {
          await page.locator(`${SIDEBAR} nav a[href="${to}"]`).first().click();
          await page.waitForURL((u) => u.pathname === to);
          await page.goBack();
          await page.waitForURL((u) => u.pathname === o.start);
          await page.goForward();
          await page.waitForURL((u) => u.pathname === to);
        }
        await page.reload();
        await expectHealthy(page);
        expect(pathOf(page)).toBe(to);
        await page.goto(to);
        await expectHealthy(page);
        expect(pathOf(page)).toBe(to);
      });
  });
}
