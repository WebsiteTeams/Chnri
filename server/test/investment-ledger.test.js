// Investment module, Phase 6: payments (recorded, then verified by the other party),
// engine-driven return records, agreement activation and completion, project updates.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');
const Notification = require('../src/models/Notification');

const who = {};
const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const AG = '/investments/agreements';
let seq = 0;

const NPS = { model: 'net_profit_sharing', sharePercent: '10', revenueDefinition: 'Sales', costDefinition: 'Construction', returnFrequency: 'quarterly', repaymentConditions: 'Quarterly', exitConditions: 'None' };
const FIXED = { model: 'fixed_return', ratePercent: '10', period: 'one_time', returnFrequency: 'one_time', repaymentConditions: 'At maturity', exitConditions: 'None' };
const form = (fields, withFile) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, String(v)); if (withFile) f.append('file', new Blob([h.PDF], { type: 'application/pdf' }), 'proof.pdf'); return f; };

/** A signed agreement for ₹1 cr, written straight to the database so each test starts from "signed". */
async function signed(provider, investor, { terms = NPS, status = 'signed', amount = 1000000000, maturity = '2029-01-15' } = {}) {
  seq += 1;
  const o = await Inv.InvestmentOpportunity.create({
    provider: who[provider]._id, status: 'published', publishedAt: new Date(), projectName: `Ledger ${seq}`, title: `Ledger ${seq}`, category: 'plots', city: 'Chennai',
    totalProjectValuePaise: 70000000000, totalInvestmentPaise: 20000000000, minInvestmentPaise: 500000000, maxInvestmentPaise: 5000000000, durationMonths: 24, startDate: new Date('2027-01-15'), terms,
  });
  const e = await Inv.InvestmentEnquiry.create({ enquiryId: `ENQ-LEDG${String(seq).padStart(6, '0')}`, opportunity: o._id, investor: who[investor]._id, provider: o.provider, amountPaise: amount, status: 'agreement_signed', active: true });
  const a = await Inv.InvestmentAgreement.create({
    agreementNo: `AGR-LEDG${String(seq).padStart(6, '0')}`, opportunity: o._id, enquiry: e._id, investor: who[investor]._id, provider: o.provider, status, signedAt: new Date(), version: 1,
    current: { amountPaise: amount, startDate: new Date('2027-01-15'), maturityDate: new Date(maturity), durationMonths: 24, terms, schedule: [] },
  });
  return { o, e, id: String(a._id), a };
}
const pay = (who_, id, fields, withFile) => as(who_, 'POST', `${AG}/${who_ === 'asha' || who_ === 'vikram' ? 'investor' : 'provider'}/${id}/transactions`, form(fields, withFile));
const door = (name) => (['asha', 'vikram'].includes(name) ? 'investor' : 'provider');
const ledger = async (name, id) => (await as(name, 'GET', `${AG}/${door(name)}/${id}/ledger`)).json.data;
const decide = (name, id, tid, decision, note) => as(name, 'POST', `${AG}/${door(name)}/${id}/transactions/${tid}/decision`, { decision, note });
const inv = { kind: 'investment', mode: 'bank_transfer', paidOn: '2026-12-01' };

before(async () => {
  await h.start();
  await Promise.all(Object.values(Inv).filter((m) => m.init).map((m) => m.init()));
  const people = { admin: ['admin'], kumar: ['builder'], asha: ['buyer'], vikram: ['buyer'] };
  for (const [name, [role]] of Object.entries(people)) { who[name] = await h.makeUser(role); tokens[name] = await h.login(who[name]); }
  const approve = async (name, roles) => { const p = await Inv.InvestmentProfile.create({ user: who[name]._id }); for (const r of roles) p.roles[r] = { status: 'approved', appliedAt: new Date() }; await p.save(); };
  await approve('kumar', ['provider']); await approve('asha', ['investor']); await approve('vikram', ['investor']);
});
after(() => h.stop());

test('an investment payment counts only once the provider verifies it, and verification puts the agreement in force', async () => {
  const { id, e } = await signed('kumar', 'asha');
  const r = await pay('asha', id, { ...inv, amountPaise: 400000000, reference: 'UTR-1001', note: 'First instalment' }, true);
  assert.equal(r.status, 201, r.text);
  const tid = r.json.data.id;
  assert.equal(r.json.data.status, 'recorded');
  // recorded is not received
  let l = await ledger('asha', id);
  assert.equal(l.summary.investment.receivedPaise, 0); assert.equal(l.summary.investment.pendingPaise, 400000000);
  assert.equal((await Inv.InvestmentAgreement.findById(id)).status, 'signed');
  // the payer cannot verify their own payment; the provider cannot record the investor's
  assert.equal((await decide('asha', id, tid, 'verify')).status, 403);
  assert.equal((await pay('kumar', id, { ...inv, amountPaise: 1000 })).status, 403);
  assert.equal((await decide('kumar', id, tid, 'reject')).status, 400); // a reason is required
  const v = await decide('kumar', id, tid, 'verify');
  assert.equal(v.status, 200, v.text);
  l = await ledger('asha', id);
  assert.equal(l.summary.investment.receivedPaise, 400000000); assert.equal(l.summary.investment.remainingPaise, 600000000);
  assert.equal((await Inv.InvestmentAgreement.findById(id)).status, 'active');
  assert.equal((await Inv.InvestmentEnquiry.findById(e._id)).status, 'investment_confirmed');
  assert.equal((await decide('kumar', id, tid, 'verify')).status, 409); // already decided
  const dash = (await as('asha', 'GET', '/investments/dashboard/investor')).json.data.returns;
  assert.ok(dash.investedPaise >= 400000000);
  assert.ok((await Notification.find({ user: who.asha._id, kind: 'investment' })).some((n) => /verified/.test(n.title)));
});

test('payments cannot exceed the agreement, repeat a reference, or be recorded out of turn', async () => {
  const { id } = await signed('kumar', 'asha');
  const t1 = await pay('asha', id, { ...inv, amountPaise: 400000000, reference: 'UTR-2001' });
  assert.equal(t1.status, 201);
  assert.equal((await pay('asha', id, { ...inv, amountPaise: 700000000 })).status, 409); // 4 + 7 crore-tenths > 1 cr
  assert.equal((await pay('asha', id, { ...inv, amountPaise: 100, reference: 'utr-2001' })).status, 409); // same reference, any case
  assert.equal((await pay('asha', id, { ...inv, amountPaise: 100, paidOn: '2099-01-01' })).status, 400);
  assert.equal((await pay('asha', id, { ...inv, amountPaise: 0 })).status, 400);
  assert.equal((await pay('asha', id, { ...inv, amountPaise: 12.5 })).status, 400);
  assert.equal((await pay('asha', id, { ...inv, kind: 'return', amountPaise: 100 })).status, 403); // investors do not record returns
  // a rejected payment is not counted and frees its reference
  assert.equal((await decide('kumar', id, t1.json.data.id, 'reject', 'Not received in our account')).status, 200);
  assert.equal((await ledger('asha', id)).summary.investment.pendingPaise, 0);
  assert.equal((await pay('asha', id, { ...inv, amountPaise: 400000000, reference: 'UTR-2001' })).status, 201);
  // withdrawn by the recorder only
  const t3 = (await pay('asha', id, { ...inv, amountPaise: 1000 })).json.data.id;
  assert.equal((await as('kumar', 'POST', `${AG}/provider/${id}/transactions/${t3}/void`)).status, 403);
  assert.equal((await as('asha', 'POST', `${AG}/investor/${id}/transactions/${t3}/void`)).status, 200);
  // another investor cannot see or touch this agreement
  assert.equal((await as('vikram', 'GET', `${AG}/investor/${id}/ledger`)).status, 404);
  assert.equal((await decide('vikram', id, t1.json.data.id, 'verify')).status, 404);
});

test('payment proof is private to the two parties', async () => {
  const { id } = await signed('kumar', 'asha');
  const tid = (await pay('asha', id, { ...inv, amountPaise: 1000000, reference: 'UTR-3001' }, true)).json.data.id;
  assert.equal((await as('asha', 'GET', `${AG}/investor/${id}/transactions/${tid}/proof`)).status, 200);
  assert.equal((await as('kumar', 'GET', `${AG}/provider/${id}/transactions/${tid}/proof`)).status, 200);
  assert.equal((await as('vikram', 'GET', `${AG}/investor/${id}/transactions/${tid}/proof`)).status, 404);
  const noProof = (await pay('asha', id, { ...inv, amountPaise: 1000, reference: 'UTR-3002' })).json.data.id;
  assert.equal((await as('asha', 'GET', `${AG}/investor/${id}/transactions/${noProof}/proof`)).status, 404);
  const bad = new FormData(); Object.entries({ ...inv, amountPaise: 1000 }).forEach(([k, v]) => bad.append(k, v)); bad.append('file', new Blob(['not a pdf at all'], { type: 'application/pdf' }), 'x.pdf');
  assert.equal((await as('asha', 'POST', `${AG}/investor/${id}/transactions`, bad)).status, 400); // checked by the file's real bytes
});

test('returns are calculated by the engine, shown as due, and received only when the investor verifies', async () => {
  const { id } = await signed('kumar', 'asha');
  const body = { kind: 'return', periodKey: '2027-Q1', label: 'Quarter 1', eligibleRevenuePaise: 500000000, eligibleCosts: [{ label: 'Build', amountPaise: 300000000 }], dueDate: '2026-12-15' };
  assert.equal((await as('kumar', 'POST', `${AG}/provider/${id}/returns`, body)).status, 409); // not active yet
  const t = (await pay('asha', id, { ...inv, amountPaise: 1000000000, reference: 'UTR-4001' })).json.data.id;
  assert.equal((await decide('kumar', id, t, 'verify')).status, 200);
  assert.equal((await as('asha', 'POST', `${AG}/investor/${id}/returns`, body)).status, 404); // only the provider records what is due
  const r = await as('kumar', 'POST', `${AG}/provider/${id}/returns`, body);
  assert.equal(r.status, 201, r.text);
  let rec = r.json.data.summary.records[0];
  assert.equal(rec.duePaise, 20000000); // (5 cr − 3 cr) × 10%, worked by the engine
  assert.ok(rec.steps.length > 3); assert.equal(rec.overdue, true); assert.equal(rec.receivedPaise, 0);
  assert.equal((await as('kumar', 'POST', `${AG}/provider/${id}/returns`, body)).status, 409); // one record per period
  assert.equal((await as('kumar', 'POST', `${AG}/provider/${id}/returns`, { ...body, periodKey: 'x', kind: 'repayment' })).status, 400); // capital repayment is fixed-return only
  const pr = { kind: 'return', mode: 'upi', paidOn: '2026-12-10', returnRecordId: rec.id };
  assert.equal((await pay('kumar', id, { ...pr, amountPaise: 30000000 })).status, 409); // more than is due
  const p1 = (await pay('kumar', id, { ...pr, amountPaise: 5000000, reference: 'RET-1' }, true)).json.data.id;
  assert.equal((await ledger('asha', id)).summary.returns.receivedPaise, 0); // recorded, not received
  assert.equal((await decide('kumar', id, p1, 'verify')).status, 403); // the provider cannot confirm their own payment
  assert.equal((await decide('asha', id, p1, 'verify')).status, 200);
  const l = (await ledger('asha', id)).summary;
  assert.equal(l.returns.receivedPaise, 5000000); assert.equal(l.returns.outstandingPaise, 15000000); assert.equal(l.returns.overdueCount, 1);
  // a record with payments cannot be cancelled
  assert.equal((await as('kumar', 'POST', `${AG}/provider/${id}/returns/${rec.id}/cancel`)).status, 409);
  const dash = (await as('asha', 'GET', '/investments/dashboard/investor')).json.data.returns;
  assert.ok(dash.returnsReceivedPaise >= 5000000);
});

test('an agreement completes only after maturity and once everything due is paid and verified', async () => {
  const { id, e } = await signed('kumar', 'vikram', { maturity: '2026-12-20', status: 'active' });
  const C = `${AG}/provider/${id}/complete`;
  const rec = (await as('kumar', 'POST', `${AG}/provider/${id}/returns`, { kind: 'return', periodKey: 'final', eligibleRevenuePaise: 1000000000, eligibleCosts: [] })).json.data.summary.records[0];
  assert.equal(rec.duePaise, 100000000);
  assert.equal((await as('kumar', 'POST', C)).status, 409); // returns still owed
  const p = (await pay('kumar', id, { kind: 'return', mode: 'bank_transfer', paidOn: '2026-12-10', returnRecordId: rec.id, amountPaise: 100000000 })).json.data.id;
  assert.equal((await as('kumar', 'POST', C)).status, 409); // payment waiting for verification
  assert.equal((await decide('vikram', id, p, 'verify')).status, 200);
  assert.equal((await as('vikram', 'POST', `${AG}/investor/${id}/complete`)).status, 404); // the investor has no such door
  const done = await as('kumar', 'POST', C);
  assert.equal(done.status, 200, done.text);
  const a = await Inv.InvestmentAgreement.findById(id);
  assert.equal(a.status, 'completed'); assert.equal(a.live, false);
  assert.equal((await Inv.InvestmentEnquiry.findById(e._id)).status, 'closed');
  assert.equal((await pay('vikram', id, { ...inv, amountPaise: 100 })).status, 409); // nothing more to record
});

test('completion waits for maturity', async () => {
  const { id } = await signed('kumar', 'asha', { status: 'active', maturity: '2099-01-01' });
  assert.equal((await as('kumar', 'POST', `${AG}/provider/${id}/complete`)).status, 409);
});

test('fixed-return: the due amount is the contractual figure, and completion needs capital and return both paid', async () => {
  const { id } = await signed('kumar', 'asha', { terms: FIXED, status: 'active', amount: 2500000000, maturity: '2026-12-20' });
  const mk = (kind, key) => as('kumar', 'POST', `${AG}/provider/${id}/returns`, { kind, periodKey: key });
  const ret = (await mk('return', 'maturity-return')).json.data.summary.records.find((r) => r.kind === 'return');
  assert.equal(ret.duePaise, 250000000); // 10% of ₹2.5 cr
  const cap = (await mk('repayment', 'maturity-capital')).json.data.summary.records.find((r) => r.kind === 'repayment');
  assert.equal(cap.duePaise, 2500000000);
  for (const [r, amt, ref] of [[ret, 250000000, 'F1'], [cap, 2500000000, 'F2']]) {
    const t = (await pay('kumar', id, { kind: r.kind, mode: 'bank_transfer', paidOn: '2026-12-10', returnRecordId: r.id, amountPaise: amt, reference: ref })).json.data.id;
    assert.equal((await decide('asha', id, t, 'verify')).status, 200);
  }
  assert.equal((await as('kumar', 'POST', `${AG}/provider/${id}/complete`)).status, 200);
});

test('admin can see a ledger and settle a disputed payment with a reason; others cannot', async () => {
  const { id } = await signed('kumar', 'asha');
  const t = (await pay('asha', id, { ...inv, amountPaise: 200000000, reference: 'UTR-ADM' })).json.data.id;
  assert.equal((await as('asha', 'POST', `/admin/investments/transactions/${t}/decision`, { decision: 'verify', note: 'ok ok' })).status, 403);
  assert.equal((await as('admin', 'POST', `/admin/investments/transactions/${t}/decision`, { decision: 'verify' })).status, 400); // reason required
  assert.equal((await as('admin', 'GET', `/admin/investments/agreements/${id}/ledger`)).status, 200);
  const r = await as('admin', 'POST', `/admin/investments/transactions/${t}/decision`, { decision: 'verify', note: 'Bank statement seen by RNI support' });
  assert.equal(r.status, 200, r.text);
  assert.equal((await Inv.InvestmentAgreement.findById(id)).status, 'active');
  const log = await Inv.InvestmentAuditLog.findOne({ action: 'payment_verified_by_admin', entityId: t });
  assert.ok(log);
  assert.equal((await as('admin', 'GET', '/admin/investments/transactions')).status, 200);
  assert.ok((await as('admin', 'GET', '/admin/investments/overview')).json.data.payments);
});

test('project updates reach only the provider, admin and investors with an agreement in force', async () => {
  const { o } = await signed('kumar', 'asha');
  const U = '/investments/updates';
  assert.equal((await as('vikram', 'POST', `${U}/mine`, { opportunityId: String(o._id), title: 'Foundation', body: 'Foundation work has begun.' })).status, 403);
  assert.equal((await as('kumar', 'POST', `${U}/mine`, { opportunityId: String(o._id), title: 'Guaranteed', body: 'Your return is guaranteed and risk-free.' })).status, 400);
  const p = await as('kumar', 'POST', `${U}/mine`, { opportunityId: String(o._id), title: 'Foundation complete', body: 'Foundation work finished on schedule.', milestone: 'Foundation', progressPercent: 30 });
  assert.equal(p.status, 201, p.text);
  assert.equal((await as('asha', 'GET', `${U}/opportunity/${o._id}`)).json.data.length, 1);
  assert.equal((await as('asha', 'GET', `${U}/opportunity/${o._id}`)).json.progressPercent, 30);
  assert.equal((await as('vikram', 'GET', `${U}/opportunity/${o._id}`)).status, 404); // not an investor in it
  assert.equal((await as('admin', 'GET', `${U}/opportunity/${o._id}`)).status, 200);
  assert.equal((await h.api('GET', `${U}/opportunity/${o._id}`)).status, 401);
  assert.equal((await as('asha', 'GET', `${U}/feed`)).json.data.length >= 1, true);
  assert.equal((await as('kumar', 'PUT', `${U}/mine/${p.json.data.id}`, { title: 'Foundation done', body: 'Foundation work finished, slab next.', progressPercent: 35 })).status, 200);
  assert.equal((await as('asha', 'PUT', `${U}/mine/${p.json.data.id}`, { title: 'hack', body: 'hacked update text' })).status, 403);
  assert.equal((await as('kumar', 'DELETE', `${U}/mine/${p.json.data.id}`)).status, 200);
  assert.equal((await as('asha', 'GET', `${U}/opportunity/${o._id}`)).json.data.length, 0);
});
