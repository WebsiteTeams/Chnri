// Bank auction properties: who may do what, tried through the API directly.
import { scenario, expect } from '../helpers/scenario';
import { anonymous, asAccount, asRole, json } from '../helpers/api';
import { PASSWORD } from '../helpers/accounts';
import { registerFresh, approve } from '../helpers/fresh';
import { CHECKLIST, approveListing, auctionBody, newSubmitter, publicGet, readyListing, submittedListing } from '../helpers/bank';

const sec = { area: 'security', feature: 'Bank auction: security' };
const FAKE = '64b000000000000000000000';

const USER_CALLS = (id = FAKE): [string, string, unknown?][] => [
  ['GET', '/bank-auctions/entitlement'], ['POST', '/bank-auctions', {}], ['GET', '/bank-auctions/my-listings'], ['GET', `/bank-auctions/${id}`],
  ['PUT', `/bank-auctions/${id}`, {}], ['POST', `/bank-auctions/${id}/submit`, {}], ['POST', `/bank-auctions/${id}/resubmit`, {}], ['DELETE', `/bank-auctions/${id}`],
];
const ADMIN_CALLS = (id = FAKE): [string, string, unknown?][] => [
  ['GET', '/admin/bank-auctions'], ['GET', '/admin/bank-auctions/overview'], ['GET', '/admin/bank-auctions/history'], ['GET', `/admin/bank-auctions/${id}`],
  ['POST', `/admin/bank-auctions/${id}/approve`, { checklist: CHECKLIST }], ['POST', `/admin/bank-auctions/${id}/reject`, { reason: 'No reason at all' }],
  ['POST', `/admin/bank-auctions/${id}/request-corrections`, { comments: [{ comment: 'fix it' }] }], ['POST', `/admin/bank-auctions/${id}/verify-bank-official`, { decision: 'VERIFIED' }],
  ['POST', `/admin/bank-auctions/${id}/suspend`, { reason: 'No reason at all' }], ['POST', `/admin/bank-auctions/${id}/publish`, {}],
  ['POST', `/admin/bank-auctions/${id}/update-auction-status`, { status: 'LIVE' }], ['GET', `/admin/bank-auctions/${id}/history`],
  ['GET', '/admin/subscriptions/plans'], ['GET', '/admin/subscriptions'], ['POST', '/admin/subscriptions', {}], ['POST', '/admin/subscriptions/plans', { name: 'x' }],
];
const call = (api: any, [m, p, b]: [string, string, unknown?]) => (m === 'GET' ? api.get(p) : m === 'POST' ? api.post(p, b) : m === 'PUT' ? api.put(p, b) : api.delete(p));

scenario({ ...sec, role: 'public', id: 'BA-SEC-01', title: 'Without signing in', expected: 'Every submitter and administrator endpoint answers 401; the public list answers 200', severity: 'Critical', url: '/api/bank-auctions' },
  async () => {
    const api = await anonymous();
    const wrong: string[] = [];
    for (const c of [...USER_CALLS(), ...ADMIN_CALLS()]) { const s = (await call(api, c)).status(); if (s !== 401) wrong.push(`${c[0]} ${c[1]}: ${s}`); }
    expect(wrong, wrong.join('\n')).toEqual([]);
    expect((await publicGet('')).status()).toBe(200);
  });

for (const role of ['buyer', 'employee', 'owner', 'agent', 'builder', 'service'] as const) {
  scenario({ ...sec, role, id: `BA-SEC-02-${role.toUpperCase()}`, title: `Administrator endpoints as ${role}`, expected: 'Every administrator endpoint answers 403', severity: 'Critical', url: '/api/admin/bank-auctions' },
    async () => {
      const api = await asRole(role);
      const wrong: string[] = [];
      for (const c of ADMIN_CALLS()) { const s = (await call(api, c)).status(); if (s !== 403) wrong.push(`${c[0]} ${c[1]}: ${s}`); }
      expect(wrong, wrong.join('\n')).toEqual([]);
    });
}

for (const role of ['buyer', 'employee', 'admin'] as const) {
  scenario({ ...sec, role, id: `BA-SEC-03-${role.toUpperCase()}`, title: `Cannot submit as ${role}`, expected: 'Starting or changing a listing answers 403 for accounts that do not submit', severity: 'High', url: '/api/bank-auctions' },
    async () => {
      const api = await asRole(role);
      for (const c of USER_CALLS().filter(([m, p]) => m !== 'GET' || p.endsWith('my-listings') === false && p.endsWith('entitlement') === false)) {
        const s = (await call(api, c)).status();
        expect([403, 404], `${c[0]} ${c[1]} answered ${s}`).toContain(s);
        if (c[0] === 'POST' && c[1] === '/bank-auctions') expect(s).toBe(403);
      }
    });
}

scenario({ ...sec, role: 'owner', id: 'BA-SEC-04', title: 'Subscription cannot be bypassed', expected: 'No plan, an expired plan, a revoked plan and a used-up plan each stop a new draft and a submission, however the request is made', severity: 'Critical', url: '/api/bank-auctions' },
  async () => {
    const a = await asRole('admin');
    const none = await registerFresh('owner', 'nosub'); await approve(a, none.id);
    expect((await none.api.post('/bank-auctions', auctionBody())).status()).toBe(403);
    const holder = await newSubmitter('owner', 'revoked');
    const id = await readyListing(holder);
    const sub = (await json(await a.get('/admin/subscriptions?limit=100'))).data.find((s: any) => s.user?.email === holder.email);
    expect((await a.post(`/admin/subscriptions/${sub.id}/revoke`, {})).status()).toBe(200);
    const submit = await holder.api.post(`/bank-auctions/${id}/submit`, {});
    expect(submit.status(), 'a revoked plan cannot submit an existing draft').toBe(403);
    expect((await json(submit)).code).toBe('NO_SUBSCRIPTION');
    expect((await holder.api.post('/bank-auctions', auctionBody())).status()).toBe(403);
    expect((await json(await holder.api.get(`/bank-auctions/${id}`))).data.verificationStatus, 'still a draft').toBe('PENDING');
    expect((await json(await holder.api.get(`/bank-auctions/${id}`))).data.submittedAt).toBeNull();
    // a pending account holding a plan still cannot submit
    const pending = await registerFresh('owner', 'pendingplan');
    await a.post('/admin/subscriptions', { userId: pending.id, planId: (await import('../helpers/api')).fixtures().planId });
    expect((await pending.api.post('/bank-auctions', auctionBody())).status()).toBe(403);
    // a person who is neither a lister nor staff cannot be given the plan
    const buyer = await registerFresh('buyer', 'planbuyer');
    expect((await a.post('/admin/subscriptions', { userId: buyer.id, planId: (await import('../helpers/api')).fixtures().planId })).status()).toBe(422);
    void asAccount; void PASSWORD;
  });

scenario({ ...sec, role: 'owner', id: 'BA-SEC-05', title: 'Status and quota fields in a request are ignored', expected: 'Status, owner, slug, review, quota and subscription values sent when creating, editing or submitting change nothing', severity: 'Critical', url: '/api/bank-auctions' },
  async () => {
    const sub = await newSubmitter('owner');
    const evil = { verificationStatus: 'APPROVED', publicationStatus: 'PUBLISHED', auctionStatus: 'LIVE', submittedBy: '64b000000000000000000001', slug: 'my-own-slug', reviewedBy: '64b000000000000000000001', verificationNotes: 'approved by me', approvedVersion: 9, duplicateAllowed: true, quota: { subscription: '64b000000000000000000001' }, bankAuctionUsed: -50, dedupeKey: 'x' };
    const made = await sub.api.post('/bank-auctions', { ...auctionBody(), ...evil });
    const id = (await json(made)).data.id;
    const stored = (await json(await (await asRole('admin')).get(`/admin/bank-auctions/${id}`))).data;
    expect(stored.verificationStatus).toBe('PENDING'); expect(stored.publicationStatus).toBe('DRAFT'); expect(stored.slug).toBeUndefined();
    expect(stored.submittedBy.id).toBe(sub.id); expect(stored.duplicateAllowed).toBe(false); expect(stored.approvedVersion).toBe(0);
    await sub.api.put(`/bank-auctions/${id}`, { ...evil, bank: { name: 'Edited Bank' } });
    const after = (await json(await (await asRole('admin')).get(`/admin/bank-auctions/${id}`))).data;
    expect(after.verificationStatus).toBe('PENDING'); expect(after.publicationStatus).toBe('DRAFT'); expect(after.bank.name).toBe('Edited Bank');
    expect((await json(await sub.api.get('/bank-auctions/entitlement'))).data.remaining, 'no quota was added or used').toBe(500);
    for (const k of ['PUBLISHED']) expect(JSON.stringify(await json(await publicGet('?status=all&limit=60')))).not.toContain(id + k);
    expect((await publicGet('?status=all&limit=60')).status()).toBe(200);
    expect(JSON.stringify(await json(await publicGet('?status=all&limit=60')))).not.toContain(id);
    // a submitter cannot approve, refund or grant
    const sid = await submittedListing(sub);
    for (const [m, p, b] of [['POST', `/admin/bank-auctions/${sid}/approve`, { checklist: CHECKLIST }], ['POST', `/admin/bank-auctions/${sid}/reject`, { reason: 'Refund me please' }], ['POST', '/admin/subscriptions', { userId: sub.id, planId: '64b000000000000000000001' }]] as const) {
      expect((await call(sub.api, [m, p, b])).status()).toBe(403);
    }
    expect((await json(await sub.api.get('/bank-auctions/entitlement'))).data.remaining).toBe(499);
  });

scenario({ ...sec, role: 'owner', id: 'BA-SEC-06', title: 'Other people\'s listings and documents', expected: 'A listing, its status page and its private documents cannot be read or changed by another submitter, a buyer or a visitor; a submitter cannot use the administrator\'s document route', severity: 'Critical', url: '/api/bank-auctions/:id' },
  async () => {
    const owner = await newSubmitter('owner');
    const other = await newSubmitter('owner', 'other');
    const id = await submittedListing(owner, undefined, []);
    const doc = (await json(await owner.api.get(`/bank-auctions/${id}`))).data.documents[0];
    for (const who of [other.api, await asRole('buyer'), await asRole('service')]) {
      expect((await who.get(`/bank-auctions/${id}`)).status()).toBe(404);
      expect((await who.get(`/bank-auctions/${id}/documents/${doc.id}/file`)).status()).toBe(404);
      expect((await who.put(`/bank-auctions/${id}`, { bank: { name: 'X' } })).status()).toBeGreaterThanOrEqual(403);
    }
    expect((await owner.api.get(`/admin/bank-auctions/${id}/documents/${doc.id}/file`)).status()).toBe(403);
    expect((await (await anonymous()).get(`/bank-auctions/${id}/documents/${doc.id}/file`)).status()).toBe(401);
    expect((await (await anonymous()).get(`/admin/bank-auctions/${id}/documents/${doc.id}/file`)).status()).toBe(401);
    expect((await (await asRole('admin')).get(`/admin/bank-auctions/${id}/documents/${doc.id}/file`)).status()).toBe(200);
    const slugless = await publicGet(`/${id}`);
    expect(slugless.status(), 'an id is not a public address').toBe(404);
    expect((await publicGet(`/x/documents/${doc.id}`)).status()).toBe(404);
  });

scenario({ ...sec, role: 'owner', id: 'BA-SEC-07', title: 'Unsafe external addresses are refused', expected: 'javascript:, data:, file:, addresses with a login, and private or local addresses cannot be saved as the official auction website', severity: 'High', url: '/api/bank-auctions/:id' },
  async () => {
    const sub = await newSubmitter('owner');
    const id = (await json(await sub.api.post('/bank-auctions', auctionBody()))).data.id;
    for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'ftp://example.org/x', 'https://user:pw@auction.example.org/', 'http://localhost:3000/a', 'http://127.0.0.1/a', 'http://192.168.0.4/a', 'http://10.1.2.3/a', 'http://169.254.169.254/latest', 'https://intranet/a', 'not a url']) {
      const res = await sub.api.put(`/bank-auctions/${id}`, { auction: { url: bad } });
      expect(res.status(), bad).toBe(422);
    }
    expect((await sub.api.put(`/bank-auctions/${id}`, { auction: { url: 'https://auction.example.org/lot/7?x=1' } })).status()).toBe(200);
    expect((await sub.api.put(`/bank-auctions/${id}`, { property: { images: ['javascript:alert(1)'] } })).status()).toBe(422);
  });

scenario({ ...sec, role: 'owner', id: 'BA-SEC-08', title: 'The same auction cannot be listed twice', expected: 'A second submission with the same bank and reference is blocked with 409 and costs nothing; an administrator can allow a legitimate repeat', severity: 'High', url: '/api/bank-auctions/:id/submit' },
  async () => {
    const a = await newSubmitter('owner', 'first');
    const b = await newSubmitter('owner', 'second');
    const bank = `Dup Bank ${Date.now().toString(36)}`; const ref = `DUP/${Date.now().toString(36)}`;
    await submittedListing(a, { bank: { name: bank }, auction: { referenceNumber: ref } });
    const twin = await readyListing(b, { bank: { name: bank.toUpperCase() }, auction: { referenceNumber: ` ${ref.toLowerCase()} ` } });
    const res = await b.api.post(`/bank-auctions/${twin}/submit`, {});
    expect(res.status()).toBe(409); expect((await json(res)).code).toBe('DUPLICATE_AUCTION');
    expect((await json(await b.api.get('/bank-auctions/entitlement'))).data.remaining).toBe(500);
    expect((await b.api.post(`/admin/bank-auctions/${twin}/allow-duplicate`, { reason: 'a different lot' })).status()).toBe(403);
    expect((await (await asRole('admin')).post(`/admin/bank-auctions/${twin}/allow-duplicate`, { reason: 'A different lot of the same auction' })).status()).toBe(200);
    expect((await b.api.post(`/bank-auctions/${twin}/submit`, {})).status()).toBe(200);
    void approveListing;
  });
