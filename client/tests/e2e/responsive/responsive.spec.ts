// Phase 8: every important page at the eight requested screen sizes.
// Checked on each: no sideways page scroll, a way to navigate, the first
// images load, and the page shows its content. Screenshots of every page at
// the widest and narrowest sizes are attached to the results.
import { scenario, expect } from '../helpers/scenario';
import { settle } from '../helpers/page';
import { anonymous, asRole, fixtures, json } from '../helpers/api';
import type { RoleKey } from '../helpers/accounts';
import type { Page, TestInfo } from '@playwright/test';
import fs from 'node:fs';
import nodePath from 'node:path';
import { REPORT_DIR } from '../helpers/env';
const path_join = nodePath.join;
const fs_mkdir = (d: string) => fs.mkdirSync(d, { recursive: true });

const VIEWPORTS = [
  { w: 1920, h: 1080, kind: 'Desktop' }, { w: 1440, h: 900, kind: 'Desktop' }, { w: 1366, h: 768, kind: 'Desktop' },
  { w: 1024, h: 768, kind: 'Tablet' }, { w: 768, h: 1024, kind: 'Tablet' },
  { w: 430, h: 932, kind: 'Mobile' }, { w: 390, h: 844, kind: 'Mobile' }, { w: 375, h: 812, kind: 'Mobile' },
];
const SHOT_AT = new Set([1920, 375]);

async function pagesFor(role: RoleKey): Promise<string[]> {
  const anon = await anonymous();
  const prop = (await json(await anon.get('/properties?limit=1'))).data[0];
  const project = (await json(await anon.get('/projects?limit=1'))).data[0];
  const service = (await json(await anon.get('/services?limit=1'))).data[0];
  const mine = async (r: RoleKey, path: string) => (await json(await (await asRole(r)).get(path))).data?.[0];
  switch (role) {
    case 'public': return ['/', '/properties', `/property/${prop.slug}`, '/projects', `/project/${project.slug}`, '/services', `/service/${service.slug}`, '/agents', '/builders', '/about', '/contact', '/login', '/register', '/register/owner', '/no-such-page'];
    case 'buyer': return ['/account/enquiries', '/account/shortlist', '/account/settings', '/account/visits'];
    case 'owner': return ['/dashboard', '/dashboard/properties', '/dashboard/property/new', `/dashboard/property/${(await mine('owner', '/properties/mine/list')).id}/edit`, '/dashboard/leads', '/dashboard/profile'];
    case 'agent': return ['/dashboard', '/dashboard/properties', '/dashboard/agent/verification', '/dashboard/leads'];
    case 'builder': return ['/dashboard', '/dashboard/projects', '/dashboard/project/new', '/dashboard/builder/verification'];
    case 'service': return ['/dashboard', '/dashboard/services', '/dashboard/service/new', `/dashboard/service/${(await mine('service', '/services/mine/list')).id}/edit`, '/dashboard/service/verification'];
    case 'admin': return ['/dashboard/admin', '/dashboard/admin/users', '/dashboard/admin/properties', '/dashboard/admin/projects', '/dashboard/admin/home-page', '/dashboard/admin/employees', '/dashboard/admin/service-providers', '/dashboard/admin/audit-log'];
    case 'employee': return ['/staff', '/staff/users', '/staff/user-verification', '/staff/properties'];
    case 'rental-owner': { const f = fixtures(); return ['/rentals', '/rentals/properties', `/rentals/properties/${f.propertyId}`, '/rentals/team', '/rentals/settings']; }
    default: return ['/rentals', '/rentals/properties'];
  }
}

async function check(page: Page, path: string, vp: { w: number; h: number }, role: RoleKey, info: TestInfo, problems: string[]) {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await settle(page).catch(() => {});
  await page.waitForTimeout(250);
  const m = await page.evaluate(() => {
    const doc = document.documentElement;
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const imgs = [...document.images].filter((i) => { const r = i.getBoundingClientRect(); return r.top < innerHeight && r.width > 8 && visible(i); });
    const nav = [...document.querySelectorAll('header nav a, aside nav a')].filter(visible).length;
    const burger = [...document.querySelectorAll('.nav-burger, .app-menu-btn, .rn-menu')].filter(visible).length;
    const wide = [...document.querySelectorAll('main *')].filter((el) => { const r = el.getBoundingClientRect(); return r.right > innerWidth + 2 && visible(el) && !el.closest('.table-wrap, .carousel-track, [style*="overflow"], pre, .scroll-x, .pills, .chipset'); }).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`);
    return {
      overflow: doc.scrollWidth - innerWidth, broken: imgs.filter((i) => i.complete && !i.naturalWidth).length, nav, burger, wide,
      edge: (() => { const h = document.querySelector('main h1, main h2'); return h ? Math.round(h.getBoundingClientRect().left) : 99; })(),
      text: document.body.innerText.length, notFound: document.body.innerText.includes('This page has been sold'),
    };
  });
  if (m.overflow > 1) problems.push(`${path}: page scrolls sideways by ${m.overflow}px${m.wide.length ? ` (wide: ${m.wide.join(', ')})` : ''}`);
  if (m.broken) problems.push(`${path}: ${m.broken} image(s) in view did not load`);
  if (!m.nav && !m.burger) problems.push(`${path}: no navigation and no menu button`);
  if (vp.w <= 600 && m.edge < 8 && !path.startsWith('/dashboard') && !path.startsWith('/staff') && !path.startsWith('/rentals')) problems.push(`${path}: the main heading starts ${m.edge}px from the screen edge (no side margin)`);
  if (m.text < 40) problems.push(`${path}: nearly empty page`);
  if (m.notFound && path !== '/no-such-page') problems.push(`${path}: shows the 404 page`);
  if (SHOT_AT.has(vp.w) || problems.length) {
    const name = `${role}-${vp.w}x${vp.h}-${path.replace(/\W+/g, '_').slice(0, 50)}`;
    const dir = path_join(REPORT_DIR, 'screens');
    fs_mkdir(dir);
    const file = path_join(dir, `${name}.png`);
    await page.screenshot({ path: file, fullPage: false });
    await info.attach(name, { path: file, contentType: 'image/png' });
  }
}

const ROLES_TO_CHECK: RoleKey[] = ['public', 'buyer', 'owner', 'agent', 'builder', 'service', 'admin', 'employee', 'rental-owner', 'rental-manager'];

for (const role of ROLES_TO_CHECK) {
  for (const vp of VIEWPORTS) {
    scenario({
      id: `RESP-${role.toUpperCase()}-${vp.w}`, role, feature: `Responsive: ${vp.kind} ${vp.w}×${vp.h}`, area: 'responsive', severity: 'Low', cross: false,
      title: `Pages at ${vp.w}×${vp.h}`, expected: 'No sideways scrolling, no broken images in view, a way to navigate, no empty pages',
      url: 'key pages',
    }, async ({ as }, info) => {
      info.setTimeout(150_000);
      const page = await as(role, { width: vp.w, height: vp.h });
      const problems: string[] = [];
      for (const path of await pagesFor(role)) await check(page, path, vp, role, info, problems);
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }
}
