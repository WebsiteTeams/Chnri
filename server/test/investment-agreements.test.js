// Investment module, Phase 4: agreements, versions, review, signing, and the
// calculation tied to an agreement's own terms.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');
const Notification = require('../src/models/Notification');

const who = {};
const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const P = '/investments/agreements/provider';
const I = '/investments/agreements/investor';
const pdf = h.PDF;
const file = (kind, name = 'agreement.pdf') => { const f = new FormData(); f.append('kind', kind); f.append('file', new Blob([pdf], { type: 'application/pdf' }), name); return f; };
const notes = async (name) => (await Notification.find({ user: who[name]._id, kind: 'investment' }).sort({ createdAt: 1 })).map((n) => n.title);
let seq = 0;

const TERMS = { model: 'net_profit_sharing', sharePercent: '10', revenueDefinition: 'Unit sale proceeds', costDefinition: 'Land, construction and approvals', returnFrequency: 'on_completion', repaymentConditions: 'Within 60 days of final sale', exitConditions: 'No exit before completion' };
async function listing(provider, over = {}) {
  seq += 1;
  return Inv.InvestmentOpportunity.create({
    provider: who[provider]._id, status: 'published', publishedAt: new Date(), projectName: `Agreement Test ${seq}`, title: `Agreement Test ${seq}`, category: 'plots', city: 'Chennai',
    totalProjectValuePaise: 70000000000, totalInvestmentPaise: 20000000000, minInvestmentPaise: 500000000, maxInvestmentPaise: 5000000000, durationMonths: 24,
    startDate: new Date('2027-01-15'), closingDate: new Date('2027-06-30'), terms: TERMS, ...over,
  });
}
async function enquiry(o, investor, over = {}) {
  seq += 1;
  return Inv.InvestmentEnquiry.create({
    enquiryId: `ENQ-TEST${String(seq).padStart(6, '0')}`, opportunity: o._id, investor: who[investor]._id, provider: o.provider, amountPaise: 1000000000, status: 'discussion', active: true,
    history: [{ from: null, to: 'discussion', by: who[investor]._id, byRole: 'investor', at: new Date() }], ...over,
  });
}
const draft = async (provider, e, body = {}) => as(provider, 'POST', P, { enquiryId: String(e._id), ...body });
// a complete agreement, sent for signature
async function ready(provider, investor, { oppOver, amount } = {}) {
  const o = await listing(provider, oppOver); const e = await enquiry(o, investor, amount ? { amountPaise: amount } : {});
  const c = await draft(provider, e); assert.equal(c.status, 201, c.text);
  const id = c.json.data.id;
  assert.equal((await as(provider, 'POST', `${P}/${id}/submit`)).status, 200);
  assert.equal((await as('admin', 'POST', `/admin/investments/agreements/${id}/decision`, { decision: 'approve' })).status, 200);
  return { o, e, id };
}

before(async () => {
  await h.start();
  await Promise.all(Object.values(Inv).filter((m) => m.init).map((m) => m.init()));
  const people = { admin: ['admin'], kumar: ['builder'], ravi: ['owner'], asha: ['buyer'], vikram: ['buyer'] };
  for (const [name, [role]] of Object.entries(people)) { who[name] = await h.makeUser(role); tokens[name] = await h.login(who[name]); }
  const approve = async (name, roles) => { const p = await Inv.InvestmentProfile.create({ user: who[name]._id }); for (const r of roles) p.roles[r] = { status: 'approved', appliedAt: new Date() }; await p.save(); };
  await approve('kumar', ['provider']); await approve('ravi', ['provider']); await approve('asha', ['investor']); await approve('vikram', ['investor']);
});
after(() => h.stop());

test('only the listing\'s provider can start an agreement, from an open enquiry they have taken up', async () => {
  const o = await listing('kumar');
  const e = await enquiry(o, 'asha');
  assert.equal((await h.api('POST', P, { body: { enquiryId: String(e._id) } })).status, 401);
  assert.equal((await as('asha', 'POST', P, { enquiryId: String(e._id) })).status, 403); // an investor is not a provider
  assert.equal((await draft('ravi', e)).status, 404); // another provider's enquiry
  assert.equal((await draft('kumar', await enquiry(o, 'vikram', { status: 'new' }))).status, 409); // not yet in contact
  assert.equal((await draft('kumar', await enquiry(await listing('kumar'), 'vikram', { status: 'rejected', active: false }))).status, 409);
  assert.equal((await draft('kumar', e, { status: 'signed' })).status, 400);
  assert.equal((await draft('kumar', e, { investor: String(who.vikram._id) })).status, 400);

  const r = await draft('kumar', e);
  assert.equal(r.status, 201, r.text);
  const a = r.json.data;
  assert.match(a.agreementNo, /^AGR-[0-9A-F]{10}$/);
  assert.equal(a.status, 'draft'); assert.equal(a.version, 1);
  assert.equal(a.terms.amountPaise, 1000000000); // the investor's enquiry amount
  assert.equal(a.terms.model, 'net_profit_sharing'); assert.equal(a.terms.details.sharePercent, '10'); // copied from the listing
  assert.equal(a.terms.maturityDate, '2029-01-15');
  assert.equal(a.investor.name, who.asha.name);
  assert.match(a.notice, /does not draft, review or verify/);
  assert.equal((await Inv.InvestmentEnquiry.findById(e._id)).status, 'agreement_pending');
  assert.equal((await draft('kumar', e)).status, 409); // one live agreement per enquiry
  assert.equal((await as('asha', 'GET', I)).json.total, 0); // a draft is private to the provider
  assert.equal((await as('asha', 'GET', `${I}/${a.id}`)).status, 404);
});

test('edits are validated, versioned and only allowed while a draft', async () => {
  const e = await enquiry(await listing('kumar'), 'asha');
  const id = (await draft('kumar', e)).json.data.id;
  const put = (b) => as('kumar', 'PUT', `${P}/${id}`, b);
  assert.equal((await put({})).status, 400);
  for (const [b, why] of [[{ amountPaise: 1.5 }, 'fraction'], [{ amountPaise: -1 }, 'negative'], [{ amountPaise: '100' }, 'string'], [{ terms: { ...TERMS, sharePercent: '101' } }, 'share over 100'],
    [{ terms: { ...TERMS, model: 'ponzi' } }, 'bad model'], [{ startDate: 'tomorrow' }, 'bad date'], [{ schedule: [{ label: 'x', kind: 'gift', dueDate: '2027-02-01', amountPaise: 5 }] }, 'bad kind'],
    [{ version: 9 }, 'client-set version'], [{ status: 'signed' }, 'client-set status'], [{ investor: String(who.vikram._id) }, 'client-set investor']]) assert.equal((await put(b)).status, 400, why);
  const one = await put({ amountPaise: 1500000000, changeNote: 'Investor raised the amount' });
  assert.equal(one.json.data.version, 2);
  const two = await put({ terms: { ...TERMS, sharePercent: '12.5' } });
  assert.equal(two.json.data.version, 3);
  assert.deepEqual(two.json.data.versions.map((v) => v.version), [1, 2, 3]);
  assert.equal(two.json.data.versions[0].snapshot.amountPaise, 1000000000); // the first version is kept as it was
  assert.equal(two.json.data.versions[1].reason, 'Investor raised the amount');
  assert.equal(two.json.data.versions[2].snapshot.terms.sharePercent, '12.5');
  // switching models drops the old model's fields
  const sw = await put({ terms: { model: 'revenue_sharing', sharePercent: '8', revenueDefinition: 'All sales', returnFrequency: 'annual', repaymentConditions: 'x', exitConditions: 'y', costDefinition: 'should vanish' } });
  assert.equal(sw.json.data.terms.details.costDefinition, undefined);
  assert.equal(sw.json.data.terms.model, 'revenue_sharing');
  const audit = (await as('admin', 'GET', '/admin/investments/audit?entityType=InvestmentAgreement')).json.data.filter((x) => x.action === 'agreement_edited');
  assert.ok(audit.length >= 3);
  assert.equal((await as('ravi', 'PUT', `${P}/${id}`, { amountPaise: 600000000 })).status, 404);
});

test('submitting needs a complete, consistent agreement within the opportunity\'s limits', async () => {
  const o = await listing('kumar', { terms: { model: 'net_profit_sharing', sharePercent: '10' } , totalInvestmentPaise: 6000000000 });
  const e = await enquiry(o, 'asha', { amountPaise: 5000000000 });
  const id = (await draft('kumar', e)).json.data.id;
  const sub = () => as('kumar', 'POST', `${P}/${id}/submit`);
  const first = await sub();
  assert.equal(first.status, 422);
  for (const m of ['Which revenue is counted', 'Which costs are deducted', 'Return frequency', 'Repayment terms', 'Exit conditions']) assert.ok(first.json.missing.includes(m), m);
  await as('kumar', 'PUT', `${P}/${id}`, { terms: TERMS, amountPaise: 6000000000 });
  assert.ok((await sub()).json.missing.some((m) => /minimum and maximum/.test(m))); // above the opportunity's maximum
  await as('kumar', 'PUT', `${P}/${id}`, { amountPaise: 5000000000, maturityDate: '2026-01-01' });
  assert.ok((await sub()).json.missing.some((m) => /Maturity must be after/.test(m)));
  await as('kumar', 'PUT', `${P}/${id}`, { maturityDate: '2029-01-15', schedule: [{ label: 'First', kind: 'investment', dueDate: '2027-02-01', amountPaise: 1000000000 }] });
  assert.ok((await sub()).json.missing.some((m) => /instalments must add up/.test(m)));
  await as('kumar', 'PUT', `${P}/${id}`, { schedule: [{ label: 'First', kind: 'investment', dueDate: '2027-02-01', amountPaise: 2000000000 }, { label: 'Second', kind: 'investment', dueDate: '2027-06-01', amountPaise: 3000000000 }] });
  assert.equal((await sub()).json.data.status, 'pending_review');
  assert.equal((await as('kumar', 'PUT', `${P}/${id}`, { amountPaise: 600000000 })).status, 409); // locked in review
  assert.equal((await sub()).status, 409);

  // a second agreement cannot push the total past what the opportunity seeks
  const e2 = await enquiry(o, 'vikram', { amountPaise: 2000000000 });
  const id2 = (await draft('kumar', e2)).json.data.id;
  await as('kumar', 'PUT', `${P}/${id2}`, { terms: TERMS });
  const over = await as('kumar', 'POST', `${P}/${id2}/submit`);
  assert.equal(over.status, 409);
  assert.match(over.json.message, /more than the total/);
});

test('RNI reviews the record: approve sends it to the parties, return sends it back with a reason', async () => {
  const o = await listing('kumar'); const e = await enquiry(o, 'asha');
  const id = (await draft('kumar', e)).json.data.id;
  await as('kumar', 'POST', `${P}/${id}/submit`);
  const D = (decision, reason) => as('admin', 'POST', `/admin/investments/agreements/${id}/decision`, { decision, reason });
  assert.equal((await as('kumar', 'POST', `/admin/investments/agreements/${id}/decision`, { decision: 'approve' })).status, 403);
  assert.equal((await as('asha', 'GET', '/admin/investments/agreements')).status, 403);
  assert.equal((await D('return')).status, 400);
  assert.equal((await D('return', 'Maturity date does not match the schedule')).json.data.status, 'draft');
  assert.equal((await as('kumar', 'GET', `${P}/${id}`)).json.data.reviewNote, 'Maturity date does not match the schedule');
  assert.ok((await notes('kumar')).some((t) => /returned to draft/.test(t)));
  assert.equal((await D('approve')).status, 409); // not in review any more
  assert.equal((await as('kumar', 'POST', `${P}/${id}/submit`)).status, 200);
  assert.equal((await as('kumar', 'POST', `${P}/${id}/withdraw`)).json.data.status, 'draft');
  await as('kumar', 'POST', `${P}/${id}/submit`);
  assert.equal((await D('approve')).json.data.status, 'sent_for_signature');
  assert.ok((await notes('asha')).some((t) => /ready for signature/.test(t)));
  const seen = await as('asha', 'GET', `${I}/${id}`);
  assert.equal(seen.status, 200);
  assert.equal(seen.json.data.terms.amountPaise, 1000000000);
  assert.equal((await as('vikram', 'GET', `${I}/${id}`)).status, 404); // another investor
  assert.equal((await as('ravi', 'GET', `${P}/${id}`)).status, 404); // another provider
  assert.equal((await as('kumar', 'PUT', `${P}/${id}`, { amountPaise: 600000000 })).status, 409);
});

test('signing needs the signed copy and both parties; an uploaded file is not legal verification', async () => {
  const { e, id } = await ready('kumar', 'asha');
  const conf = (name, side) => as(name, 'POST', `/investments/agreements/${side}/${id}/confirm-signed`);
  assert.equal((await conf('kumar', 'provider')).status, 409); // no signed copy yet
  const up = (name, side, kind) => as(name, 'POST', `/investments/agreements/${side}/${id}/documents`, file(kind));
  assert.equal((await up('asha', 'investor', 'ownership')).status, 400); // not an agreement kind
  const signedDoc = await up('asha', 'investor', 'agreement_signed');
  assert.equal(signedDoc.status, 201, signedDoc.text);
  assert.equal(signedDoc.json.data.status, 'submitted'); // "submitted", not "verified"
  assert.equal((await as('asha', 'POST', `/investments/agreements/investor/${id}/documents`, (() => { const f = new FormData(); f.append('kind', 'agreement_signed'); f.append('file', new Blob([Buffer.from('MZ-not-a-pdf-at-all-1234')]), 'x.pdf'); return f; })())).status, 400);
  const c1 = await conf('kumar', 'provider');
  assert.equal(c1.json.data.status, 'sent_for_signature'); // one party is not enough
  assert.ok(c1.json.data.confirmations.provider);
  assert.equal((await conf('kumar', 'provider')).status, 409);
  assert.equal((await up('kumar', 'provider', 'agreement_other')).status, 409); // no new files after a confirmation
  assert.equal((await as('asha', 'DELETE', `/investments/agreements/investor/${id}/documents/${signedDoc.json.data.id}`)).status, 409);
  const c2 = await conf('asha', 'investor');
  assert.equal(c2.json.data.status, 'signed');
  assert.ok(c2.json.data.signedAt);
  assert.equal((await Inv.InvestmentEnquiry.findById(e._id)).status, 'agreement_signed'); // the enquiry follows
  assert.ok((await notes('kumar')).some((t) => /is signed/.test(t)) && (await notes('asha')).some((t) => /is signed/.test(t)));
  assert.equal((await as('kumar', 'POST', `${P}/${id}/decline`, { reason: 'changed my mind' })).status, 409); // too late to decline
  // an enquiry at this point cannot be moved by hand
  assert.equal((await as('kumar', 'POST', `/investments/enquiries/received/${e._id}/status`, { status: 'discussion' })).status, 409);

  // files are reachable only by the two parties and RNI
  const dl = (name, side) => as(name, 'GET', `/investments/agreements/${side}/${id}/documents/${signedDoc.json.data.id}/file`);
  assert.equal((await dl('asha', 'investor')).status, 200);
  assert.equal((await dl('kumar', 'provider')).status, 200);
  assert.ok((await dl('kumar', 'provider')).text.startsWith('%PDF'));
  assert.equal((await dl('vikram', 'investor')).status, 404);
  assert.equal((await dl('ravi', 'provider')).status, 404);
  assert.equal((await as('admin', 'GET', `/admin/investments/documents/${signedDoc.json.data.id}/file`)).status, 200);
  const log = (await as('admin', 'GET', `/admin/investments/audit?entityType=InvestmentDocument`)).json.data.map((x) => x.action);
  assert.ok(log.includes('agreement_document_view'));
  // not reachable through the public opportunity routes
  assert.equal((await as('asha', 'GET', `/investments/opportunities/${String(e.opportunity)}/documents/${signedDoc.json.data.id}/file`)).status, 404);
});

test('either party can decline an unsigned agreement with a reason, and a new one can then be made', async () => {
  const { e, id } = await ready('kumar', 'vikram');
  assert.equal((await as('vikram', 'POST', `${I}/${id}/decline`, {})).status, 400);
  const d = await as('vikram', 'POST', `${I}/${id}/decline`, { reason: 'Terms changed in negotiation' });
  assert.equal(d.json.data.status, 'terminated');
  assert.ok((await notes('kumar')).some((t) => /was declined/.test(t)));
  assert.equal((await as('vikram', 'GET', `${I}/${id}`)).status, 200); // they can still see what they declined
  assert.equal((await as('vikram', 'POST', `${I}/${id}/decline`, { reason: 'again please' })).status, 409);
  const again = await draft('kumar', e);
  assert.equal(again.status, 201); // a terminated agreement no longer blocks the enquiry
});

test('calculations come from the agreement\'s own terms; the request cannot change them', async () => {
  const { id } = await ready('kumar', 'asha');
  const calc = (b, name = 'asha', side = 'investor') => as(name, 'POST', `/investments/agreements/${side}/${id}/calculate`, b);
  const r = await calc({ eligibleRevenuePaise: 70000000000, eligibleCosts: [{ label: 'Project cost', amountPaise: 50000000000 }] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.data.model, 'net_profit_sharing');
  assert.equal(r.json.data.returnPaise, '2000000000'); // ₹20 lakh: ₹2 cr profit × the agreed 10%
  assert.equal(r.json.data.illustrative, true);
  assert.ok(r.json.data.steps.length >= 5);
  const prov = await calc({ eligibleRevenuePaise: 70000000000, eligibleCosts: [{ amountPaise: 50000000000 }] }, 'kumar', 'provider');
  assert.equal(prov.json.data.returnPaise, '2000000000'); // both parties get the same answer from the same engine
  assert.equal((await calc({ eligibleRevenuePaise: 70000000000, sharePercent: '90' })).status, 400); // the share is the agreement's, not the caller's
  assert.equal((await calc({ eligibleRevenuePaise: 70000000000, model: 'fixed_return' })).status, 400);
  assert.equal((await calc({})).status, 400);
  assert.equal((await calc({ eligibleRevenuePaise: -1 })).status, 400);
  assert.equal((await calc({ eligibleRevenuePaise: 1000, eligibleCosts: [{ amountPaise: 9000 }] })).json.data.returnPaise, '0'); // a loss pays nothing
  assert.equal((await calc({ eligibleRevenuePaise: 100 }, 'vikram')).status, 404);
  assert.equal((await calc({ eligibleRevenuePaise: 100 }, 'ravi', 'provider')).status, 404);
});

test('a fixed-return agreement is blocked until the legal gate is on, then projects the contractual amount', async () => {
  const fixedTerms = { model: 'fixed_return', ratePercent: '10', period: 'one_time', returnFrequency: 'one_time', repaymentConditions: 'On maturity', exitConditions: 'None' };
  const o = await listing('kumar', { terms: fixedTerms }); const e = await enquiry(o, 'asha', { amountPaise: 2500000000 });
  assert.equal((await draft('kumar', e)).status, 400);
  await as('admin', 'PUT', '/admin/investments/settings', { flags: { fixedReturnListings: true } });
  const c = await draft('kumar', e);
  assert.equal(c.status, 201, c.text);
  assert.equal(c.json.data.projection.returnPaise, '250000000'); // ₹2.5 lakh
  assert.equal(c.json.data.projection.totalPayablePaise, '2750000000'); // ₹27.5 lakh
  assert.equal(c.json.data.projection.kind, 'contractual_estimate');
  const id = c.json.data.id;
  const monthly = await as('kumar', 'PUT', `${P}/${id}`, { terms: { ...fixedTerms, ratePercent: '1', period: 'monthly' }, durationMonths: 12 });
  assert.equal(monthly.json.data.projection.returnPaise, '300000000'); // 1% a month for 12 months on ₹25 lakh
  const calc = await as('asha', 'POST', `/investments/agreements/provider/${id}/calculate`, {});
  assert.equal(calc.status, 403); // an investor cannot use the provider's door
  await as('admin', 'PUT', '/admin/investments/settings', { flags: { fixedReturnListings: false } });
  assert.equal((await as('kumar', 'POST', `${P}/${id}/submit`)).status, 422); // the gate is checked again on submit
});

test('admin can see and end any agreement; the overview counts them', async () => {
  const { id } = await ready('ravi', 'asha');
  const list = (await as('admin', 'GET', '/admin/investments/agreements?status=sent_for_signature')).json;
  assert.ok(list.data.some((a) => a.id === id));
  assert.equal((await as('admin', 'GET', '/admin/investments/agreements?status=nope')).status, 400);
  const detail = (await as('admin', 'GET', `/admin/investments/agreements/${id}`)).json.data;
  assert.equal(detail.provider.name, who.ravi.name);
  assert.equal((await as('admin', 'POST', `/admin/investments/agreements/${id}/decision`, { decision: 'terminate' })).status, 400);
  const t = await as('admin', 'POST', `/admin/investments/agreements/${id}/decision`, { decision: 'terminate', reason: 'Complaint upheld' });
  assert.equal(t.json.data.status, 'terminated');
  assert.ok((await notes('asha')).some((x) => /terminated by RNI/.test(x)) && (await notes('ravi')).some((x) => /terminated by RNI/.test(x)));
  assert.equal((await as('admin', 'POST', `/admin/investments/agreements/${id}/decision`, { decision: 'terminate', reason: 'again' })).status, 409);
  const ov = (await as('admin', 'GET', '/admin/investments/overview')).json.data;
  assert.ok(ov.agreements.terminated >= 1 && ov.agreements.signed >= 1);
});
