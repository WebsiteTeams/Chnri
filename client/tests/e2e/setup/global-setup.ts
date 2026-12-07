// Runs once, after the API and web servers are up: signs every role in through
// the real login endpoint (one saved session per role), prepares the rental
// organizations the rental roles need, and records the environment.
import { chromium, firefox, webkit, request, type FullConfig } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { API_URL, AUTH_DIR, REPORT_DIR, WEB_URL, assertLocal } from '../helpers/env';
import { LOGIN_ROLES, PASSWORD, QA, ROLES, authFile } from '../helpers/accounts';
import { Api, asAccount } from '../helpers/api';

export default async function globalSetup(_config: FullConfig) {
  assertLocal(WEB_URL);
  assertLocal(API_URL);
  fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  fs.mkdirSync(AUTH_DIR, { recursive: true });

  // one saved session per role, from a real sign-in
  for (const key of LOGIN_ROLES) {
    const r = ROLES[key];
    const ctx = await request.newContext();
    const res = await ctx.post(`${API_URL}/auth/login`, { data: { email: r.email, password: r.password || PASSWORD } });
    if (!res.ok()) throw new Error(`Setup: ${key} (${r.email}) could not sign in: ${res.status()} ${await res.text()}`);
    const { token } = await res.json();
    fs.writeFileSync(path.join(AUTH_DIR, `${key}.token.json`), JSON.stringify({ token }));
    fs.writeFileSync(authFile(key), JSON.stringify({
      cookies: [], origins: [{ origin: new URL(WEB_URL).origin, localStorage: [{ name: 'rni_token', value: token }] }],
    }));
    await ctx.dispose();
  }

  // rental organizations: one for the rental team, one belonging to somebody else
  const fixtures: Record<string, any> = {};
  const owner = await asAccount('rental.owner@qa.test', PASSWORD);
  const made = async (api: Api, p: Promise<any>) => { const res = await p; if (!res.ok()) throw new Error(`Setup: ${res.url()} -> ${res.status()} ${await res.text()}`); return (await res.json()).data; };

  const org = await made(owner, owner.post('/rentals/organizations', { name: 'QA Rental Organization', phone: '9000000001', email: 'org@qa.test' }));
  const prop = await made(owner, owner.post(`/rentals/organizations/${org.id}/properties`, { name: 'QA Sunrise PG', type: 'pg', address: { locality: 'Adyar', city: 'Chennai', pincode: '600020' }, details: { gender_policy: 'any', food_included: true } }));
  const floor = await made(owner, owner.post(`/rentals/properties/${prop.id}/floors`, { number: 1, name: 'First floor' }));
  const room = await made(owner, owner.post(`/rentals/properties/${prop.id}/rooms`, { floor_id: floor.id, number: '101', sharing: 'double', rent: 7000, deposit: 14000 }));
  const bed = await made(owner, owner.post(`/rentals/properties/${prop.id}/rooms/${room.id}/beds`, { number: 'A' }));
  Object.assign(fixtures, { orgId: org.id, propertyId: prop.id, floorId: floor.id, roomId: room.id, bed });

  for (const role of ['manager', 'warden', 'accountant', 'receptionist', 'maintenance', 'security']) {
    await made(owner, owner.post(`/rentals/organizations/${org.id}/members`, { email: `rental.${role}@qa.test`, role, all_properties: true }));
    const member = await asAccount(`rental.${role}@qa.test`, PASSWORD);
    const me = await (await member.get('/rentals/me')).json();
    const invite = me.invitations?.[0];
    if (!invite) throw new Error(`Setup: no invitation for ${role}`);
    await made(member, member.post(`/rentals/invitations/${invite.id}/accept`, {}));
    await member.dispose();
  }

  const owner2 = await asAccount(QA.rentalOwner2.email, PASSWORD);
  const org2 = await made(owner2, owner2.post('/rentals/organizations', { name: 'QA Other Organization' }));
  const prop2 = await made(owner2, owner2.post(`/rentals/organizations/${org2.id}/properties`, { name: 'QA Other PG', type: 'pg', address: { locality: 'Guindy', city: 'Chennai' } }));
  Object.assign(fixtures, { otherOrgId: org2.id, otherPropertyId: prop2.id });
  // a plan with plenty of Bank Auction listings, which the browser tests grant to the people they create
  const adminApi = await asAccount('admin@demo.com', PASSWORD);
  const plan = await made(adminApi, adminApi.post('/admin/subscriptions/plans', { name: 'E2E Auction plan', bankAuctionListings: true, bankAuctionQuota: 500, periodDays: 365 }));
  Object.assign(fixtures, { planId: plan.id });
  await adminApi.dispose();
  fs.writeFileSync(path.join(AUTH_DIR, 'fixtures.json'), JSON.stringify(fixtures, null, 2));
  await owner.dispose(); await owner2.dispose();

  // what the run was done with
  const versions: Record<string, string> = {};
  for (const [name, type] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]] as const) {
    try { const b = await type.launch(); versions[name] = b.version(); await b.close(); } catch (e: any) { versions[name] = `not available: ${String(e.message).split('\n')[0]}`; }
  }
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.writeFileSync(path.join(REPORT_DIR, 'environment.json'), JSON.stringify({
    startedAt: new Date().toISOString(), node: process.version, os: `${os.type()} ${os.release()} (${os.arch()})`,
    playwright: JSON.parse(fs.readFileSync(path.resolve('node_modules/@playwright/test/package.json'), 'utf8')).version, browsers: versions, web: WEB_URL, api: API_URL,
    database: 'rni_e2e on local MongoDB (dropped and re-seeded at every start)',
  }, null, 2));
}
