// Investment module, Phase 3: express interest, enquiry tracking, messages,
// meetings, notifications, and who can see what.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');
const Notification = require('../src/models/Notification');

const who = {};
const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const BASE = '/investments/enquiries';
const future = (hours = 48) => new Date(Date.now() + hours * 3600 * 1000).toISOString();
let opp; let other;

async function listing(provider, over = {}) {
  return Inv.InvestmentOpportunity.create({
    provider: who[provider]._id, status: 'published', publishedAt: new Date(), projectName: 'Enquiry Test', title: 'Enquiry Test Project', category: 'plots', city: 'Chennai',
    totalProjectValuePaise: 70000000000, totalInvestmentPaise: 20000000000, minInvestmentPaise: 500000000, maxInvestmentPaise: 5000000000, durationMonths: 24,
    closingDate: new Date(Date.now() + 90 * 24 * 3600 * 1000), terms: { model: 'revenue_sharing', sharePercent: '10', revenueDefinition: 'x' }, ...over,
  });
}
const body = (o, over = {}) => ({ opportunityId: String(o._id), amountPaise: 1000000000, preference: 'lump_sum', message: 'Interested.', shareContact: false, understood: true, ...over });
const enquire = (name, o, over) => as(name, 'POST', `${BASE}/mine`, body(o, over));
const firstId = async () => (await as('asha', 'GET', `${BASE}/mine`)).json.data.find((e) => e.opportunity.title === 'Enquiry Test Project').id;
const notes = async (name) => (await Notification.find({ user: who[name]._id, kind: 'investment' }).sort({ createdAt: 1 })).map((n) => n.title);

before(async () => {
  await h.start();
  await Promise.all(Object.values(Inv).filter((m) => m.init).map((m) => m.init()));
  const people = { admin: ['admin'], kumar: ['builder'], ravi: ['owner'], asha: ['buyer'], vikram: ['buyer'], nobody: ['buyer'] };
  for (const [name, [role]] of Object.entries(people)) { who[name] = await h.makeUser(role); tokens[name] = await h.login(who[name]); }
  const approve = async (name, roles, extra = {}) => {
    const p = await Inv.InvestmentProfile.create({ user: who[name]._id, ...extra });
    for (const r of roles) p.roles[r] = { status: 'approved', appliedAt: new Date() };
    await p.save();
  };
  await approve('kumar', ['provider', 'investor']); await approve('ravi', ['provider']);
  await approve('asha', ['investor'], { investor: { investorType: 'individual', city: 'Madurai', occupation: 'Doctor' } });
  await approve('vikram', ['investor']);
  opp = await listing('kumar'); other = await listing('ravi', { title: 'Ravi Project' });
});
after(() => h.stop());

test('only an approved investor can express interest, and only in a live listing', async () => {
  assert.equal((await h.api('POST', `${BASE}/mine`, { body: body(opp) })).status, 401);
  assert.equal((await enquire('nobody', opp)).status, 403);
  assert.equal((await enquire('ravi', opp)).status, 403); // a provider who is not an investor
  assert.equal((await enquire('kumar', opp)).status, 403); // approved investor, but it is their own listing
  for (const status of ['draft', 'submitted', 'approved', 'paused', 'closed']) {
    const o = await listing('ravi', { status });
    assert.equal((await enquire('asha', o)).status, 404, status);
  }
  const held = await listing('ravi', { adminHold: true });
  assert.equal((await enquire('asha', held)).status, 404);
  const ended = await listing('ravi', { closingDate: new Date(Date.now() - 3 * 24 * 3600 * 1000) });
  assert.equal((await enquire('asha', ended)).status, 409);
});

test('the amount, the form and the acknowledgement are validated on the server', async () => {
  for (const [over, why] of [
    [{ amountPaise: 499999999 }, 'below the minimum'], [{ amountPaise: 5000000001 }, 'above the maximum'], [{ amountPaise: 1000.5 }, 'a fraction of a paisa'],
    [{ amountPaise: '1000000000' }, 'a string'], [{ amountPaise: -5 }, 'negative'], [{ understood: false }, 'not acknowledged'], [{ understood: undefined }, 'missing acknowledgement'],
    [{ shareContact: 'yes' }, 'not a boolean'], [{ preference: 'whatever' }, 'bad preference'], [{ durationMonths: 0 }, 'bad duration'], [{ status: 'investment_confirmed' }, 'extra field'],
    [{ investor: String(who.vikram._id) }, 'someone else as the investor'], [{ message: 'x'.repeat(1501) }, 'message too long'],
  ]) assert.equal((await enquire('asha', opp, over)).status, 400, why);
  assert.equal((await enquire('asha', { _id: 'nope' })).status, 400);
  assert.equal((await Inv.InvestmentEnquiry.countDocuments({ investor: who.asha._id })), 0);
});

test('an enquiry gets a unique id, is saved with its history, and tells the provider', async () => {
  const r = await enquire('asha', opp, { shareContact: true, durationMonths: 24 });
  assert.equal(r.status, 201, r.text);
  assert.match(r.json.data.enquiryId, /^ENQ-[0-9A-F]{10}$/);
  assert.equal(r.json.data.status, 'new');
  assert.equal((await enquire('asha', opp)).status, 409); // one open enquiry per investor and listing
  const v = await enquire('vikram', opp);
  assert.notEqual(v.json.data.enquiryId, r.json.data.enquiryId);
  const e = await Inv.InvestmentEnquiry.findById(r.json.data.id).lean();
  assert.equal(String(e.provider), String(who.kumar._id)); // from the listing, not the request
  assert.equal(String(e.investor), String(who.asha._id)); // from the session
  assert.equal(e.history[0].to, 'new');
  assert.ok(e.consentAt && e.consentVersion >= 1);
  assert.ok((await notes('kumar')).some((t) => t.includes(r.json.data.enquiryId)));
  const mineList = (await as('asha', 'GET', `${BASE}/mine`)).json;
  assert.equal(mineList.total, 1);
  assert.equal(mineList.data[0].opportunity.title, 'Enquiry Test Project');
  assert.equal((await as('kumar', 'GET', `${BASE}/received`)).json.total, 2);
});

test('contact details reach the provider only with the investor\'s consent, and KYC never', async () => {
  const mineIds = (await as('asha', 'GET', `${BASE}/mine`)).json.data;
  const list = (await as('kumar', 'GET', `${BASE}/received`)).json.data;
  const withConsent = list.find((e) => e.id === mineIds[0].id);
  const without = list.find((e) => e.id !== mineIds[0].id);
  assert.equal(withConsent.investor.email, who.asha.email);
  assert.equal(withConsent.investor.phone, who.asha.phone);
  assert.equal(withConsent.investor.city, 'Madurai');
  assert.equal(without.investor.email, undefined);
  assert.equal(without.investor.phone, undefined);
  assert.equal(without.investor.name, who.vikram.name);
  assert.equal(JSON.stringify(list).includes('kyc'), false);
  // the investor never sees the provider's contact details or private notes
  const mine = (await as('asha', 'GET', `${BASE}/mine/${withConsent.id}`)).json.data;
  assert.equal(JSON.stringify(mine).includes(who.kumar.email), false);
  assert.deepEqual(Object.keys(mine.provider), ['name', 'companyName']); // a name and a company, no phone or email field
});

test('other investors and providers cannot reach an enquiry at all (IDOR)', async () => {
  const id = await firstId();
  const mid = new Inv.InvestmentEnquiry()._id;
  for (const [m, url, b] of [
    ['GET', `${BASE}/mine/${id}`], ['POST', `${BASE}/mine/${id}/cancel`, {}], ['POST', `${BASE}/mine/${id}/messages`, { text: 'hi' }],
    ['POST', `${BASE}/mine/${id}/meetings`, { at: future(), mode: 'phone' }],
  ]) assert.equal((await as('vikram', m, url, b)).status, 404, `vikram ${m} ${url}`);
  for (const [m, url, b] of [
    ['GET', `${BASE}/received/${id}`], ['POST', `${BASE}/received/${id}/status`, { status: 'contacted' }], ['POST', `${BASE}/received/${id}/notes`, { text: 'x' }],
    ['POST', `${BASE}/received/${id}/messages`, { text: 'hi' }], ['POST', `${BASE}/received/${id}/meetings`, { at: future(), mode: 'phone' }],
  ]) assert.equal((await as('ravi', m, url, b)).status, 404, `ravi ${m} ${url}`);
  // an investor cannot use the provider's door, nor a provider the investor's
  assert.equal((await as('vikram', 'GET', `${BASE}/received/${id}`)).status, 403);
  assert.equal((await as('ravi', 'GET', `${BASE}/mine/${id}`)).status, 403);
  assert.equal((await as('asha', 'GET', `${BASE}/mine/${mid}`)).status, 404);
  assert.equal((await as('admin', 'GET', `${BASE}/mine/${id}`)).status, 403);
  assert.equal((await as('ravi', 'GET', `${BASE}/received`)).json.total, 0);
});

test('opening an enquiry marks it viewed once; the provider moves it forward with a recorded history', async () => {
  const id = await firstId();
  const first = await as('kumar', 'GET', `${BASE}/received/${id}`);
  assert.equal(first.json.data.status, 'viewed');
  await as('kumar', 'GET', `${BASE}/received/${id}`);
  assert.equal((await Inv.InvestmentEnquiry.findById(id)).history.filter((x) => x.to === 'viewed').length, 1);
  assert.equal((await notes('asha')).filter((t) => /was viewed/.test(t)).length, 1);

  const st = (status, note) => as('kumar', 'POST', `${BASE}/received/${id}/status`, { status, note });
  assert.equal((await st('agreement_signed')).status, 400); // set only by the agreement records, never by hand
  assert.equal((await st('investment_confirmed')).status, 400);
  assert.equal((await st('new')).status, 400);
  assert.equal((await st('viewed')).status, 400);
  assert.equal((await st('contacted')).json.data.status, 'contacted');
  assert.equal((await st('contacted')).status, 409);
  assert.equal((await st('discussion')).json.data.status, 'discussion');
  assert.equal((await st('negotiation')).json.data.status, 'negotiation');
  assert.equal((await st('agreement_pending', 'Draft agreement being prepared')).json.data.status, 'agreement_pending');
  const hist = (await as('asha', 'GET', `${BASE}/mine/${id}`)).json.data.history;
  assert.deepEqual(hist.map((x) => x.to), ['new', 'viewed', 'contacted', 'discussion', 'negotiation', 'agreement_pending']);
  assert.deepEqual([...new Set(hist.slice(2).map((x) => x.by))], ['provider']);
  assert.ok((await notes('asha')).some((t) => /negotiation/.test(t)));
  const audit = (await as('admin', 'GET', `/admin/investments/audit?entityType=InvestmentEnquiry`)).json.data.map((x) => x.action);
  assert.ok(audit.includes('enquiry_created') && audit.includes('enquiry_status'));
});

test('two parties acting at once cannot both win', async () => {
  const o = await listing('kumar', { title: 'Race' });
  const e = (await enquire('vikram', o)).json.data;
  const results = await Promise.all([
    as('kumar', 'POST', `${BASE}/received/${e.id}/status`, { status: 'contacted' }),
    as('vikram', 'POST', `${BASE}/mine/${e.id}/cancel`, {}),
  ]);
  const codes = results.map((r) => r.status).sort();
  assert.ok(codes[0] === 200 && (codes[1] === 409 || codes[1] === 200), `got ${codes}`);
  const hist = (await Inv.InvestmentEnquiry.findById(e.id)).history;
  const froms = hist.map((x) => x.from);
  assert.equal(new Set(froms).size, froms.length); // each status was left only once
});

test('rejecting needs a reason; ended enquiries are frozen; the investor can cancel and ask again', async () => {
  const o = await listing('kumar', { title: 'Reject path' });
  const e = (await enquire('asha', o)).json.data;
  const st = (status, note) => as('kumar', 'POST', `${BASE}/received/${e.id}/status`, { status, note });
  assert.equal((await st('rejected')).status, 400);
  assert.equal((await st('rejected', 'Outside our investor profile')).json.data.status, 'rejected');
  assert.ok((await notes('asha')).some((t) => /rejected/.test(t)));
  assert.equal((await st('contacted')).status, 409);
  assert.equal((await as('asha', 'POST', `${BASE}/mine/${e.id}/cancel`, {})).status, 409);
  assert.equal((await as('asha', 'POST', `${BASE}/mine/${e.id}/messages`, { text: 'hello' })).status, 409);
  const again = await enquire('asha', o); // a finished enquiry does not block a new one
  assert.equal(again.status, 201);
  assert.equal((await as('asha', 'POST', `${BASE}/mine/${again.json.data.id}/cancel`, { note: 'Changed my mind' })).json.data.status, 'cancelled');
  assert.ok((await notes('kumar')).some((t) => /was cancelled/.test(t)));
});

test('messages stay inside the platform; the provider\'s notes stay with the provider', async () => {
  const id = await firstId();
  assert.equal((await as('asha', 'POST', `${BASE}/mine/${id}/messages`, { text: '' })).status, 400);
  assert.equal((await as('asha', 'POST', `${BASE}/mine/${id}/messages`, { text: 'Can we see the approvals?', from: 'provider' })).status, 400);
  assert.equal((await as('asha', 'POST', `${BASE}/mine/${id}/messages`, { text: 'Can we see the approvals?' })).status, 201);
  const reply = await as('kumar', 'POST', `${BASE}/received/${id}/messages`, { text: 'Yes, uploading them today.' });
  assert.deepEqual(reply.json.data.messages.map((m) => m.from), ['investor', 'provider']);
  assert.ok((await notes('kumar')).some((t) => /New message/.test(t)) && (await notes('asha')).some((t) => /New message/.test(t)));
  const n = await as('kumar', 'POST', `${BASE}/received/${id}/notes`, { text: 'Serious buyer — offer a site visit' });
  assert.equal(n.json.data.notes.length, 1);
  const investorView = JSON.stringify((await as('asha', 'GET', `${BASE}/mine/${id}`)).json.data);
  assert.equal(investorView.includes('Serious buyer'), false);
  assert.equal((await as('asha', 'POST', `${BASE}/mine/${id}/notes`, { text: 'x' })).status, 404); // investors have no notes door
});

test('meetings: an investor asks, the provider confirms or sets one; times and links are checked', async () => {
  const id = await firstId();
  const ask = (name, b, kind = 'mine') => as(name, 'POST', `${BASE}/${kind}/${id}/meetings`, b);
  assert.equal((await ask('asha', { at: new Date(Date.now() - 3600000).toISOString(), mode: 'phone' })).status, 400);
  assert.equal((await ask('asha', { at: new Date(Date.now() + 400 * 24 * 3600000).toISOString(), mode: 'phone' })).status, 400);
  assert.equal((await ask('asha', { at: future(), mode: 'video', where: 'javascript:alert(1)' })).status, 400);
  assert.equal((await ask('asha', { at: future(), mode: 'video', where: 'http://insecure.example/x' })).status, 400);
  assert.equal((await ask('asha', { at: future(), mode: 'video' })).status, 400); // a video call needs a link
  assert.equal((await ask('asha', { at: future(), mode: 'teleport' })).status, 400);
  const r = await ask('asha', { at: future(), mode: 'video', where: 'https://meet.example.com/abc', note: 'After 6 pm' });
  assert.equal(r.status, 201);
  const req = r.json.data.meetings.at(-1);
  assert.equal(req.status, 'requested');
  assert.ok((await notes('kumar')).some((t) => /Meeting requested/.test(t)));
  assert.equal((await as('asha', 'POST', `${BASE}/mine/${id}/meetings/${req.id}/confirm`, {})).status, 404); // an investor cannot confirm their own request
  const ok = await as('kumar', 'POST', `${BASE}/received/${id}/meetings/${req.id}/confirm`, {});
  assert.equal(ok.json.data.meetings.find((m) => m.id === req.id).status, 'scheduled');
  assert.ok((await notes('asha')).some((t) => /Meeting confirmed/.test(t)));

  const set = await ask('kumar', { at: future(72), mode: 'in_person', where: 'RNI office, Adyar' }, 'received');
  assert.equal(set.json.data.meetings.at(-1).status, 'scheduled'); // a provider sets a time outright
  assert.ok((await notes('asha')).some((t) => /Meeting scheduled/.test(t)));
  const cancelled = await as('asha', 'POST', `${BASE}/mine/${id}/meetings/${set.json.data.meetings.at(-1).id}/cancel`, {});
  assert.equal(cancelled.json.data.meetings.at(-1).status, 'cancelled');
  assert.equal((await as('asha', 'POST', `${BASE}/mine/${id}/meetings/${set.json.data.meetings.at(-1).id}/cancel`, {})).status, 404);
});

test('a new enquiry moves to "meeting scheduled" when the provider fixes a meeting', async () => {
  const o = await listing('kumar', { title: 'Meeting status' });
  const e = (await enquire('vikram', o)).json.data;
  const m = await as('kumar', 'POST', `${BASE}/received/${e.id}/meetings`, { at: future(), mode: 'phone' });
  assert.equal(m.json.data.status, 'meeting_scheduled');
  assert.deepEqual(m.json.data.history.map((x) => x.to), ['new', 'meeting_scheduled']);
});

test('admin can monitor enquiries without reading the private conversation', async () => {
  assert.equal((await as('asha', 'GET', '/admin/investments/enquiries')).status, 403);
  assert.equal((await as('kumar', 'GET', '/admin/investments/enquiries')).status, 403);
  assert.equal((await as('admin', 'GET', '/admin/investments/enquiries?status=bogus')).status, 400);
  const r = (await as('admin', 'GET', '/admin/investments/enquiries')).json;
  assert.ok(r.total >= 4);
  const txt = JSON.stringify(r.data);
  assert.equal(txt.includes('Can we see the approvals'), false);
  assert.equal(txt.includes('Serious buyer'), false);
  assert.equal(txt.includes(who.asha.email), false);
  const row = r.data.find((e) => e.messageCount > 0);
  assert.ok(row && row.investor.name && row.provider.name && row.history.length);
  const ov = (await as('admin', 'GET', '/admin/investments/overview')).json.data;
  assert.equal(ov.enquiries.total, r.total);
});
