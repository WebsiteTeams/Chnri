// Investment module, Phase 5: consultant referrals with investor consent, and
// the figures behind the investor, provider, consultant and admin dashboards.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');
const Notification = require('../src/models/Notification');

const who = {};
const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const REF = '/investments/referrals';
const DASH = '/investments/dashboard';
const notes = async (name) => (await Notification.find({ user: who[name]._id, kind: 'investment' }).sort({ createdAt: 1 })).map((n) => n.title);
let seq = 0;
let opp;

const listing = (provider, over = {}) => { seq += 1; return Inv.InvestmentOpportunity.create({
  provider: who[provider]._id, status: 'published', publishedAt: new Date(), projectName: `Dash ${seq}`, title: `Dash Project ${seq}`, category: 'plots', city: 'Chennai',
  totalProjectValuePaise: 70000000000, totalInvestmentPaise: 20000000000, minInvestmentPaise: 500000000, maxInvestmentPaise: 5000000000, durationMonths: 24,
  startDate: new Date('2027-01-15'), closingDate: new Date(Date.now() + 90 * 86400000), terms: { model: 'revenue_sharing', sharePercent: '10', revenueDefinition: 'x' }, ...over }); };
const enquiry = (o, investor, over = {}) => { seq += 1; return Inv.InvestmentEnquiry.create({
  enquiryId: `ENQ-DASH${String(seq).padStart(6, '0')}`, opportunity: o._id, investor: who[investor]._id, provider: o.provider, amountPaise: 1000000000, status: 'discussion', active: true,
  history: [{ from: null, to: 'discussion', by: who[investor]._id, byRole: 'investor', at: new Date() }], ...over }); };
const agreement = (o, e, status, over = {}) => { seq += 1; return Inv.InvestmentAgreement.create({
  agreementNo: `AGR-DASH${String(seq).padStart(6, '0')}`, opportunity: o._id, enquiry: e._id, investor: e.investor, provider: e.provider, status, live: !['terminated', 'completed'].includes(status),
  current: { amountPaise: e.amountPaise, startDate: new Date('2027-01-15'), maturityDate: new Date('2029-01-15'), durationMonths: 24, terms: o.terms, schedule: [] }, history: [{ to: status, at: new Date() }], ...over }); };

before(async () => {
  await h.start();
  await Promise.all(Object.values(Inv).filter((m) => m.init).map((m) => m.init()));
  const people = { admin: ['admin'], kumar: ['builder'], ravi: ['owner'], asha: ['buyer'], vikram: ['buyer'], meena: ['agent'], plain: ['buyer'] };
  for (const [name, [role]] of Object.entries(people)) { who[name] = await h.makeUser(role); tokens[name] = await h.login(who[name]); }
  const approve = async (name, roles) => { const p = await Inv.InvestmentProfile.create({ user: who[name]._id }); for (const r of roles) p.roles[r] = { status: 'approved', appliedAt: new Date() }; await p.save(); };
  await approve('kumar', ['provider']); await approve('ravi', ['provider']); await approve('asha', ['investor']); await approve('vikram', ['investor']); await approve('meena', ['consultant']);
  opp = await listing('kumar');
});
after(() => h.stop());

test('referrals: a consultant refers by email, and the answer never reveals who invests', async () => {
  const refer = (b, name = 'meena') => as(name, 'POST', `${REF}/mine`, { opportunityId: String(opp._id), ...b });
  assert.equal((await h.api('POST', `${REF}/mine`, { body: {} })).status, 401);
  assert.equal((await refer({ email: who.asha.email }, 'asha')).status, 403); // an investor is not a consultant
  const known = await refer({ email: who.asha.email, note: 'A good fit for your plots interest' });
  const unknown = await refer({ email: 'nobody.at.all@example.com' });
  const notInvestor = await refer({ email: who.plain.email });
  for (const r of [known, unknown, notInvestor]) assert.equal(r.status, 202);
  assert.equal(known.json.message, unknown.json.message); // identical answers
  assert.equal(known.json.message, notInvestor.json.message);
  assert.equal((await refer({ email: who.asha.email })).status, 202); // a repeat is accepted quietly
  assert.equal(await Inv.InvestmentReferral.countDocuments({ consultant: who.meena._id }), 3); // not 4

  // what the consultant sees before anyone accepts is the same for all three
  const list = (await as('meena', 'GET', `${REF}/mine`)).json.data;
  assert.equal(list.length, 3);
  assert.ok(list.every((r) => r.status === 'referred' && r.investor === null && r.consentAt === null));
  assert.ok((await notes('asha')).some((t) => /was referred to you/.test(t)));
  assert.equal((await notes('plain')).length, 0); // someone without an investor profile is not contacted
});

test('referrals: bad input, promises of returns, and unavailable listings are refused', async () => {
  const refer = (b) => as('meena', 'POST', `${REF}/mine`, { opportunityId: String(opp._id), ...b });
  assert.equal((await refer({ email: 'not-an-email' })).status, 400);
  assert.equal((await refer({ email: 'x@example.com', status: 'accepted' })).status, 400);
  assert.equal((await refer({ email: 'x@example.com', investor: String(who.asha._id) })).status, 400);
  assert.equal((await refer({ email: who.meena.email })).status, 400);
  for (const note of ['Guaranteed 20% returns', 'This is risk-free', 'assured profit for you', 'You will double your money']) assert.equal((await refer({ email: 'x@example.com', note })).status, 400, note);
  const draft = await listing('kumar', { status: 'draft' });
  assert.equal((await as('meena', 'POST', `${REF}/mine`, { opportunityId: String(draft._id), email: 'x@example.com' })).status, 404);
  const held = await listing('kumar', { adminHold: true });
  assert.equal((await as('meena', 'POST', `${REF}/mine`, { opportunityId: String(held._id), email: 'x@example.com' })).status, 404);
});

test('referrals: nothing moves until the investor accepts; their enquiry then drives the status', async () => {
  const incoming = (await as('asha', 'GET', `${REF}/incoming`)).json.data;
  assert.equal(incoming.length, 1);
  assert.equal(incoming[0].status, 'pending');
  assert.equal(incoming[0].consultant.name, who.meena.name);
  assert.equal((await as('vikram', 'GET', `${REF}/incoming`)).json.total, 0);
  const rid = incoming[0].id;
  assert.equal((await as('vikram', 'POST', `${REF}/incoming/${rid}/accept`, { understood: true })).status, 404); // someone else's
  assert.equal((await as('meena', 'POST', `${REF}/incoming/${rid}/accept`, { understood: true })).status, 403); // the consultant cannot consent for them
  assert.equal((await as('asha', 'POST', `${REF}/incoming/${rid}/accept`, {})).status, 400); // consent must be explicit
  assert.equal((await as('asha', 'POST', `${REF}/incoming/${rid}/accept`, { understood: true })).json.data.status, 'accepted');
  assert.equal((await as('asha', 'POST', `${REF}/incoming/${rid}/accept`, { understood: true })).status, 404); // answered once
  assert.ok((await notes('meena')).some((t) => /was accepted/.test(t)));

  let mine = (await as('meena', 'GET', `${REF}/mine`)).json.data.find((r) => r.invitedEmail === who.asha.email);
  assert.equal(mine.status, 'accepted');
  assert.equal(mine.investor.name, who.asha.name); // named only now
  assert.ok(mine.consentAt);

  // the investor goes on to enquire; the referral follows the enquiry
  const e = await as('asha', 'POST', '/investments/enquiries/mine', { opportunityId: String(opp._id), amountPaise: 1000000000, shareContact: false, understood: true });
  assert.equal(e.status, 201, e.text);
  const eid = e.json.data.id;
  const status = async () => (await as('meena', 'GET', `${REF}/mine`)).json.data.find((r) => r.invitedEmail === who.asha.email).status;
  assert.equal(await status(), 'accepted');
  await Inv.InvestmentEnquiry.updateOne({ _id: eid }, { status: 'contacted' }); assert.equal(await status(), 'contacted');
  await Inv.InvestmentEnquiry.updateOne({ _id: eid }, { status: 'negotiation' }); assert.equal(await status(), 'discussion');
  await Inv.InvestmentEnquiry.updateOne({ _id: eid }, { status: 'agreement_pending' }); assert.equal(await status(), 'agreement_pending');
  await Inv.InvestmentEnquiry.updateOne({ _id: eid }, { status: 'agreement_signed' }); assert.equal(await status(), 'completed');
  await Inv.InvestmentEnquiry.updateOne({ _id: eid }, { status: 'rejected' }); assert.equal(await status(), 'rejected');

  // the consultant never sees the investor's amount, message or contact details
  const raw = JSON.stringify((await as('meena', 'GET', `${REF}/mine`)).json);
  for (const leak of ['amountPaise', 'phone', 'shareContact', 'email"']) assert.equal(raw.includes(leak), false, leak);
  // the provider's enquiry view does not name the consultant, and the consultant's door is closed to it
  assert.equal((await as('meena', 'GET', `/investments/enquiries/received/${eid}`)).status, 403);
  const hist = (await Inv.InvestmentReferral.findOne({ consultant: who.meena._id, investor: who.asha._id })).history.map((x) => x.event);
  assert.deepEqual(hist, ['referred', 'accepted', 'enquiry_made']);
  const audit = (await as('admin', 'GET', '/admin/investments/audit?entityType=InvestmentReferral')).json.data.map((x) => x.action);
  assert.ok(['referral_created', 'referral_accepted'].every((a) => audit.includes(a)));
});

test('referrals: an investor can decline, and a declined referral shows as rejected', async () => {
  const o2 = await listing('ravi');
  await as('meena', 'POST', `${REF}/mine`, { opportunityId: String(o2._id), email: who.vikram.email });
  const rid = (await as('vikram', 'GET', `${REF}/incoming`)).json.data[0].id;
  assert.equal((await as('vikram', 'POST', `${REF}/incoming/${rid}/decline`, {})).json.data.status, 'declined');
  const mine = (await as('meena', 'GET', `${REF}/mine`)).json.data.find((r) => r.invitedEmail === who.vikram.email);
  assert.equal(mine.status, 'rejected');
  assert.equal(mine.investor, null); // they declined: no name
  assert.equal((await as('meena', 'GET', `${REF}/mine?status=nope`)).status, 400);
  assert.equal((await as('meena', 'GET', `${REF}/mine?status=rejected`)).json.data.length, 2); // vikram declined; asha's enquiry ended
});

test('dashboards are role-gated and built only from the caller\'s own records', async () => {
  for (const [name, role] of [['plain', 'investor'], ['plain', 'provider'], ['plain', 'consultant'], ['asha', 'provider'], ['kumar', 'investor'], ['meena', 'investor']]) {
    assert.equal((await as(name, 'GET', `${DASH}/${role}`)).status, 403, `${name} ${role}`);
  }
  assert.equal((await h.api('GET', `${DASH}/investor`)).status, 401);
});

test('provider dashboard counts match the records, with no invented figures', async () => {
  const p = await listing('ravi', { title: 'Ravi Dash A' }); const q = await listing('ravi', { title: 'Ravi Dash B', status: 'submitted' }); await listing('ravi', { status: 'draft' });
  const e1 = await enquiry(p, 'asha', { status: 'new', amountPaise: 700000000 });
  const e2 = await enquiry(p, 'vikram', { status: 'negotiation', amountPaise: 1200000000 });
  const e3 = await enquiry(q, 'asha', { status: 'cancelled', active: false, amountPaise: 900000000 });
  await agreement(p, e2, 'signed'); await agreement(q, e3, 'draft');
  const d = (await as('ravi', 'GET', `${DASH}/provider`)).json.data;
  const c = d.cards;
  assert.ok(c.totalOpportunities >= 4 && c.published >= 2); // ravi also has the listing from the referral test
  assert.equal(c.pendingApproval, 1);
  assert.equal(c.newEnquiries, 1);
  assert.equal(c.activeDiscussions, 1); // only the negotiation
  assert.equal(c.agreementsSigned, 1); assert.equal(c.agreementsInProgress, 1);
  assert.equal(c.totalInterestPaise, 700000000 + 1200000000); // cancelled enquiries are not interest
  const row = d.perOpportunity.find((x) => x.id === String(p._id));
  assert.deepEqual([row.enquiries, row.interestPaise, row.agreementsSigned, row.agreedPaise], [2, 1900000000, 1, 1200000000]);
  assert.equal(d.perOpportunity.find((x) => x.id === String(q._id)).enquiries, 1);
  assert.ok(Array.isArray(d.weekly) && d.weekly.reduce((n, w) => n + w.enquiries, 0) === 3);
  // another provider's dashboard shows none of this
  const k = (await as('kumar', 'GET', `${DASH}/provider`)).json.data;
  assert.equal(k.perOpportunity.some((x) => x.id === String(p._id)), false);
});

test('investor dashboard keeps agreed, expected, actual and received apart', async () => {
  const o = await listing('kumar'); const e = await enquiry(o, 'vikram', { amountPaise: 2500000000 });
  const fixedTerms = { model: 'fixed_return', ratePercent: '10', period: 'one_time', returnFrequency: 'one_time' };
  const o2 = await listing('kumar', { terms: fixedTerms }); const e2 = await enquiry(o2, 'vikram', { amountPaise: 2500000000 });
  await agreement(o, e, 'signed'); await agreement(o2, e2, 'active'); await agreement(o, await enquiry(await listing('kumar'), 'vikram', { amountPaise: 600000000 }), 'sent_for_signature');
  const d = (await as('vikram', 'GET', `${DASH}/investor`)).json.data;
  // vikram's signed agreement from the provider-dashboard test counts too: ₹1.2 cr + ₹2.5 cr + ₹2.5 cr
  assert.equal(d.cards.activeInvestments, 3);
  assert.equal(d.cards.agreedAmountPaise, 6200000000);
  assert.equal(d.cards.agreementsAwaitingSignature, 1);
  assert.equal(d.returns.expectedPaise, '250000000'); // ₹2.5 lakh, from the fixed-return agreement only
  assert.equal(d.returns.counted, 1); // the revenue-sharing agreement has no estimate
  // no payment has been recorded, so nothing is claimed as received
  for (const k of ['investedPaise', 'returnsReceivedPaise', 'returnsPendingPaise', 'returnsDuePaise']) assert.equal(d.returns[k], 0, k);
  assert.match(d.returns.note, /Estimates are not payments/);
  assert.ok(d.recentAgreements.every((a) => a.investor === null || a.investor.name === who.vikram.name));
  assert.ok(d.recentEnquiries.every((x) => x.id));
  const a = (await as('asha', 'GET', `${DASH}/investor`)).json.data;
  assert.equal(a.cards.agreedAmountPaise, 0); // asha has no signed agreement
});

test('consultant dashboard counts referrals and keeps commissions switched off', async () => {
  const d = (await as('meena', 'GET', `${DASH}/consultant`)).json.data;
  assert.equal(d.cards.totalReferrals, 4);
  assert.equal(d.cards.awaitingInvestor, 2); // the unknown email and the non-investor
  assert.equal(d.cards.declined, 2); // vikram declined; asha's enquiry ended
  assert.equal(d.commission.enabled, false);
  assert.match(d.commission.note, /switched off/);
  const flip = await as('admin', 'PUT', '/admin/investments/settings', { flags: { consultantCommissions: true } });
  assert.equal(flip.status, 200);
  assert.equal((await as('meena', 'GET', `${DASH}/consultant`)).json.data.commission.enabled, true);
  await as('admin', 'PUT', '/admin/investments/settings', { flags: { consultantCommissions: false } });
});

test('admin overview covers opportunities, people, enquiries, agreements and documents to review', async () => {
  assert.equal((await as('asha', 'GET', '/admin/investments/overview')).status, 403);
  const o = (await as('admin', 'GET', '/admin/investments/overview')).json.data;
  assert.ok(o.opportunities.published >= 4 && o.opportunities.submitted >= 1);
  assert.ok(o.provider.approved >= 2 && o.investor.approved >= 2 && o.consultant.approved >= 1);
  assert.ok(o.enquiries.total >= 5);
  assert.ok(o.agreements.signed >= 2);
  assert.deepEqual(Object.keys(o.documentsToReview).sort(), ['agreement', 'kyc', 'opportunity']);
});
