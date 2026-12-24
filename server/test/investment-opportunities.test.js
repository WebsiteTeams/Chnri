// Investment module, Phase 2: opportunities, images, encrypted documents,
// admin review, the public marketplace, KYC papers, and who can see what.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');

const who = {};
const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const file = (field, buf, name, type, fields = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  f.append(field, new Blob([buf], { type }), name);
  return f;
};
const pdf = h.PDF || Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const upload = (name, id, kind, extra = {}) => as(name, 'POST', `/investments/opportunities/mine/${id}/documents`, file('file', pdf, 'deed.pdf', 'application/pdf', { kind, ...extra }));
const MINE = '/investments/opportunities/mine';

const DRAFT = {
  projectName: 'Lakeview Residences', title: 'Lakeview Residences – construction funding', category: 'apartments',
  description: 'A 48-unit apartment project near the lake, with approved plans and construction already under way on the first block.',
  city: 'Chennai', locality: 'Adyar', address: '12 Lake Road, Adyar, Chennai', mapUrl: 'https://maps.google.com/?q=13.0,80.2',
  totalProjectValuePaise: 70000000000, projectStatus: 'under_construction', expectedCompletion: '2028-03-31',
  totalInvestmentPaise: 20000000000, minInvestmentPaise: 500000000, maxInvestmentPaise: 5000000000,
  durationMonths: 24, startDate: '2027-01-15', closingDate: '2027-06-30',
  riskDisclosure: 'Real estate projects can be delayed or make a loss. You may lose some or all of the money you invest.',
  terms: { model: 'net_profit_sharing', sharePercent: '10', revenueDefinition: 'Sale proceeds of units, excluding GST', costDefinition: 'Land, construction, approvals and agreed marketing costs', returnFrequency: 'on_completion', repaymentConditions: 'Paid within 60 days of the final sale', exitConditions: 'No exit before completion' },
};

// a complete, submitted, admin-verified, published opportunity
async function published(owner, over = {}) {
  const c = await as(owner, 'POST', MINE, { ...DRAFT, ...over });
  assert.equal(c.status, 201, c.text);
  const id = c.json.data.id;
  assert.equal((await as(owner, 'POST', `${MINE}/${id}/images`, file('image', h.PNG, 'a.png', 'image/png'))).status, 201);
  const d = await upload(owner, id, 'ownership', { visibility: 'investors', label: 'Sale deed' });
  assert.equal(d.status, 201, d.text);
  const s = await as(owner, 'POST', `${MINE}/${id}/action`, { action: 'submit' });
  assert.equal(s.status, 200, s.text);
  assert.equal((await as('admin', 'POST', `/admin/investments/documents/${d.json.data.id}/review`, { status: 'verified' })).status, 200);
  assert.equal((await as('admin', 'POST', `/admin/investments/opportunities/${id}/decision`, { decision: 'approve' })).status, 200);
  assert.equal((await as(owner, 'POST', `${MINE}/${id}/action`, { action: 'publish' })).status, 200);
  return { id, docId: d.json.data.id };
}

before(async () => {
  await h.start();
  await Promise.all(Object.values(Inv).filter((m) => m.init).map((m) => m.init()));
  const people = { admin: ['admin'], kumar: ['builder'], ravi: ['owner'], asha: ['buyer'], vikram: ['buyer'], outsider: ['builder'] };
  for (const [name, [role, extra]] of Object.entries(people)) {
    who[name] = await h.makeUser(role, extra);
    tokens[name] = await h.login(who[name]);
  }
  const approve = async (name, role) => {
    const p = await Inv.InvestmentProfile.create({ user: who[name]._id });
    p.roles[role] = { status: 'approved', appliedAt: new Date() };
    await p.save();
  };
  await approve('kumar', 'provider'); await approve('ravi', 'provider'); await approve('asha', 'investor');
  // `outsider` and `vikram` hold no approved investment role
});
after(() => h.stop());

test('only an approved provider can create opportunities', async () => {
  assert.equal((await h.api('POST', MINE, { body: DRAFT })).status, 401);
  assert.equal((await as('outsider', 'POST', MINE, DRAFT)).status, 403);
  assert.equal((await as('asha', 'POST', MINE, DRAFT)).status, 403); // an investor is not a provider
  assert.equal((await as('kumar', 'POST', MINE, DRAFT)).status, 201);
});

test('money, dates, links and videos are validated on the server', async () => {
  const bad = (patch) => as('kumar', 'POST', MINE, { ...DRAFT, ...patch });
  assert.equal((await bad({ totalProjectValuePaise: 1.5 })).status, 400);
  assert.equal((await bad({ totalProjectValuePaise: -100 })).status, 400);
  assert.equal((await bad({ minInvestmentPaise: '500' })).status, 400); // a string is not an amount
  assert.equal((await bad({ mapUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal((await bad({ videos: ['https://evil.example/v.mp4'] })).status, 400);
  assert.equal((await bad({ terms: { ...DRAFT.terms, sharePercent: '120' } })).status, 400);
  assert.equal((await bad({ terms: { ...DRAFT.terms, model: 'guaranteed_profit' } })).status, 400);
  assert.equal((await bad({ provider: who.asha._id })).status, 400); // unknown field
  assert.equal((await bad({ status: 'published' })).status, 400);
  const ok = await bad({ videos: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'] });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.data.videos[0].provider, 'youtube');
  assert.equal(ok.json.data.status, 'draft');
  assert.equal(String((await Inv.InvestmentOpportunity.findById(ok.json.data.id)).provider), String(who.kumar._id)); // from the session, not the body
});

test('models are never mixed: only the chosen model\'s fields are kept', async () => {
  const c = await as('kumar', 'POST', MINE, { ...DRAFT, terms: { ...DRAFT.terms, model: 'revenue_sharing', ratePercent: '12', period: 'annual', costDefinition: 'x' } });
  assert.equal(c.status, 201);
  const t = c.json.data.terms;
  assert.equal(t.model, 'revenue_sharing');
  assert.equal(t.sharePercent, '10');
  assert.equal(t.ratePercent, undefined); assert.equal(t.period, undefined); assert.equal(t.costDefinition, undefined);
});

test('submitting needs a complete listing, and an approved fixed return needs the legal gate', async () => {
  const c = await as('kumar', 'POST', MINE, { projectName: 'Half done' });
  const id = c.json.data.id;
  const s = await as('kumar', 'POST', `${MINE}/${id}/action`, { action: 'submit' });
  assert.equal(s.status, 422);
  assert.ok(s.json.missing.includes('Total project value'));
  assert.ok(s.json.missing.includes('At least one project image'));
  assert.ok(s.json.missing.includes('At least one ownership or land document'));

  const fixed = await as('kumar', 'POST', MINE, { ...DRAFT, terms: { model: 'fixed_return', ratePercent: '10', period: 'annual', returnFrequency: 'annual', repaymentConditions: 'Yearly', exitConditions: 'None' } });
  const fid = fixed.json.data.id;
  await as('kumar', 'POST', `${MINE}/${fid}/images`, file('image', h.PNG, 'a.png', 'image/png'));
  await upload('kumar', fid, 'ownership');
  const blocked = await as('kumar', 'POST', `${MINE}/${fid}/action`, { action: 'submit' });
  assert.equal(blocked.status, 422);
  assert.ok(blocked.json.missing.some((m) => /not enabled/.test(m)));
});

test('images and documents: real file types only, encrypted, and never public', async () => {
  const c = await as('kumar', 'POST', MINE, DRAFT);
  const id = c.json.data.id;
  assert.equal((await as('kumar', 'POST', `${MINE}/${id}/images`, file('image', Buffer.from('<html>not an image at all</html>'), 'x.png', 'image/png'))).status, 400);
  assert.equal((await as('kumar', 'POST', `${MINE}/${id}/images`, file('image', pdf, 'x.png', 'image/png'))).status, 400); // a PDF is not an image
  const img = await as('kumar', 'POST', `${MINE}/${id}/images`, file('image', h.PNG, 'a.png', 'image/png'));
  assert.equal(img.status, 201);
  const url = img.json.data.images[0];
  assert.match(url, /\/uploads\/inv-.*\.png$/);
  assert.equal((await fetch(url)).status, 200); // photos are public

  assert.equal((await upload('kumar', id, 'ownership')).status, 201);
  assert.equal((await as('kumar', 'POST', `${MINE}/${id}/documents`, file('file', Buffer.from('MZ not a pdf, an executable'), 'a.pdf', 'application/pdf', { kind: 'ownership' }))).status, 400);
  assert.equal((await upload('kumar', id, 'selfie')).status, 400); // unknown kind
  const detail = (await as('kumar', 'GET', `${MINE}/${id}`)).json.data;
  const doc = detail.documents[0];
  assert.equal(doc.visibility, 'private');
  const raw = await Inv.InvestmentDocument.findById(doc.id).lean();
  assert.ok(raw.iv && raw.authTag && raw.fileKey.endsWith('.enc'));
  const dl = await as('kumar', 'GET', `${MINE}/${id}/documents/${doc.id}/file`);
  assert.equal(dl.status, 200);
  assert.ok(dl.text.startsWith('%PDF'));
  assert.equal((await h.api('GET', `${MINE}/${id}/documents/${doc.id}/file`)).status, 401);
});

test('another provider cannot see, change or download anything of someone else\'s (IDOR)', async () => {
  const c = await as('kumar', 'POST', MINE, DRAFT);
  const id = c.json.data.id;
  const d = await upload('kumar', id, 'land');
  for (const [m, url, body] of [
    ['GET', `${MINE}/${id}`], ['PUT', `${MINE}/${id}`, { title: 'hijacked' }], ['DELETE', `${MINE}/${id}`],
    ['POST', `${MINE}/${id}/action`, { action: 'submit' }], ['GET', `${MINE}/${id}/documents/${d.json.data.id}/file`],
    ['DELETE', `${MINE}/${id}/documents/${d.json.data.id}`], ['POST', `${MINE}/${id}/images`, file('image', h.PNG, 'a.png', 'image/png')],
  ]) assert.equal((await as('ravi', m, url, body)).status, 404, `${m} ${url}`);
  assert.equal((await as('kumar', 'GET', `${MINE}/${id}`)).json.data.title, DRAFT.title);
  assert.ok((await as('ravi', 'GET', MINE)).json.data.every((o) => o.provider.id === String(who.ravi._id)));
});

test('the full path: submit → review → approve → publish, and nothing is public before then', async () => {
  const c = await as('kumar', 'POST', MINE, { ...DRAFT, title: 'Path test opportunity', projectName: 'Path Test' });
  const id = c.json.data.id;
  await as('kumar', 'POST', `${MINE}/${id}/images`, file('image', h.PNG, 'a.png', 'image/png'));
  const d = await upload('kumar', id, 'ownership');
  assert.equal((await as('kumar', 'POST', `${MINE}/${id}/action`, { action: 'publish' })).status, 409); // not approved yet
  assert.equal((await as('kumar', 'POST', `${MINE}/${id}/action`, { action: 'submit' })).status, 200);
  assert.equal((await as('kumar', 'PUT', `${MINE}/${id}`, { title: 'changed in review' })).status, 409); // locked while with RNI

  const pub = async () => (await h.api('GET', '/investments/opportunities?q=Path%20Test')).json.total;
  assert.equal(await pub(), 0);
  assert.equal((await h.api('GET', `/investments/opportunities/${id}`)).status, 404);

  const A = (decision, extra) => as('admin', 'POST', `/admin/investments/opportunities/${id}/decision`, { decision, ...extra });
  assert.equal((await as('kumar', 'POST', `/admin/investments/opportunities/${id}/decision`, { decision: 'approve' })).status, 403);
  assert.equal((await A('approve')).status, 409); // no verified ownership paper yet
  assert.equal((await A('reject')).status, 400); // a reason is required
  assert.equal((await A('start_review')).json.data.status, 'under_review');
  assert.equal((await as('admin', 'POST', `/admin/investments/documents/${d.json.data.id}/review`, { status: 'verified' })).status, 200);
  assert.equal((await A('approve')).json.data.status, 'approved');
  assert.equal(await pub(), 0); // approved is still not public: the provider publishes
  assert.equal((await as('kumar', 'POST', `${MINE}/${id}/action`, { action: 'publish' })).json.data.status, 'published');
  assert.equal(await pub(), 1);

  const hist = (await as('kumar', 'GET', `${MINE}/${id}`)).json.data.history.map((x) => x.to);
  assert.deepEqual(hist, ['submitted', 'under_review', 'approved', 'published']);
  const log = (await as('admin', 'GET', `/admin/investments/audit?entityType=InvestmentOpportunity`)).json.data.map((e) => e.action);
  assert.ok(log.includes('opportunity_approve') && log.includes('opportunity_publish'));
});

test('the marketplace: filters, sorting, and what a card and a detail page reveal', async () => {
  const a = await published('kumar', { title: 'Marketplace Alpha', projectName: 'Alpha', city: 'Coimbatore', category: 'plots', totalInvestmentPaise: 10000000000, totalProjectValuePaise: 30000000000, durationMonths: 12 });
  await published('ravi', { title: 'Marketplace Beta', projectName: 'Beta', city: 'Madurai', category: 'villas', totalInvestmentPaise: 30000000000, totalProjectValuePaise: 90000000000, durationMonths: 36, terms: { ...DRAFT.terms, model: 'revenue_sharing' } });
  const list = (qs) => h.api('GET', `/investments/opportunities?${qs}`).then((r) => r.json);
  assert.deepEqual((await list('city=coimbatore')).data.map((c) => c.projectName), ['Alpha']);
  assert.deepEqual((await list('category=villas')).data.map((c) => c.projectName), ['Beta']);
  assert.deepEqual((await list('model=revenue_sharing&q=Marketplace')).data.map((c) => c.projectName), ['Beta']);
  assert.deepEqual((await list('maxDuration=12&q=Marketplace')).data.map((c) => c.projectName), ['Alpha']);
  assert.deepEqual((await list('q=Marketplace&sort=investment_required')).data.map((c) => c.projectName), ['Beta', 'Alpha']);
  assert.deepEqual((await list('q=Marketplace&sort=project_value')).data.map((c) => c.projectName), ['Beta', 'Alpha']);
  assert.equal((await list('amountPaise=100000000&q=Marketplace')).total, 0); // below every minimum
  assert.equal((await list('amountPaise=1000000000&q=Marketplace')).total, 2);
  assert.equal((await h.api('GET', '/investments/opportunities?category=hovercraft')).status, 400);
  assert.equal((await h.api('GET', '/investments/opportunities?amountPaise=abc')).status, 400);

  const card = (await list('city=coimbatore')).data[0];
  assert.ok(card.image && card.provider.name && card.model && card.totalInvestmentPaise);
  assert.equal(JSON.stringify(card).includes('email'), false);

  const page = (await h.api('GET', `/investments/opportunities/${a.id}`)).json.data;
  assert.match(page.modelExplanation, /net profit|distributable/i);
  assert.equal(page.canSeeDocuments, false);
  assert.deepEqual(page.documents, []);
  assert.equal(page.documentCounts.ownership, 1);
  const text = JSON.stringify(page);
  for (const leak of ['email', 'phone', 'fileKey', 'authTag', 'reviewNote', 'history', 'passwordHash', 'adminHold']) assert.equal(text.includes(leak), false, leak);
  assert.equal((await h.api('GET', `/investments/opportunities/${page.slug}`)).json.data.id, a.id); // by slug too
});

test('documents: only approved investors see what the provider shared and an admin verified', async () => {
  const { id, docId } = await published('kumar', { title: 'Docs Gate Project', projectName: 'Docs Gate' });
  const privateDoc = await upload('kumar', id, 'financial', { visibility: 'private' });
  await as('admin', 'POST', `/admin/investments/documents/${privateDoc.json.data.id}/review`, { status: 'verified' });
  const url = `/investments/opportunities/${id}/documents/${docId}/file`;
  assert.equal((await h.api('GET', url)).status, 401);
  assert.equal((await as('vikram', 'GET', url)).status, 403); // signed in, not an approved investor
  assert.equal((await as('ravi', 'GET', url)).status, 403); // another provider
  const ok = await as('asha', 'GET', url);
  assert.equal(ok.status, 200);
  assert.ok(ok.text.startsWith('%PDF'));
  const page = (await as('asha', 'GET', `/investments/opportunities/${id}`)).json.data;
  assert.deepEqual(page.documents.map((d) => d.id), [docId]); // the private one is not listed
  assert.equal((await as('asha', 'GET', `/investments/opportunities/${id}/documents/${privateDoc.json.data.id}/file`)).status, 404);
  const log = (await as('admin', 'GET', `/admin/investments/audit?subject=${who.kumar._id}`)).json.data;
  assert.ok(log.some((e) => e.action === 'opportunity_document_view' && String(e.actor._id) === String(who.asha._id)));
});

test('an admin can take a listing offline, and the provider cannot put it back', async () => {
  const { id } = await published('ravi', { title: 'Suspend Me Project', projectName: 'Suspend Me' });
  const count = async () => (await h.api('GET', '/investments/opportunities?q=Suspend%20Me')).json.total;
  assert.equal(await count(), 1);
  const A = (decision, extra) => as('admin', 'POST', `/admin/investments/opportunities/${id}/decision`, { decision, ...extra });
  assert.equal((await A('suspend')).status, 400);
  assert.equal((await A('suspend', { reason: 'Complaint received' })).json.data.status, 'paused');
  assert.equal(await count(), 0);
  assert.equal((await as('ravi', 'POST', `${MINE}/${id}/action`, { action: 'resume' })).status, 403);
  assert.equal((await as('ravi', 'POST', `${MINE}/${id}/action`, { action: 'close' })).status, 403);
  assert.equal((await A('restore')).json.data.status, 'published');
  assert.equal(await count(), 1);
  // a provider who is suspended takes their live listings with them
  const prof = await Inv.InvestmentProfile.findOne({ user: who.ravi._id });
  assert.equal((await as('admin', 'POST', `/admin/investments/profiles/${prof._id}/provider/decision`, { decision: 'suspend', reason: 'Under investigation' })).status, 200);
  assert.equal(await count(), 0);
  assert.equal((await h.api('GET', `/investments/opportunities/${id}`)).status, 404);
  assert.equal((await as('ravi', 'GET', MINE)).status, 403);
});

test('a rejected listing can be fixed and resubmitted; changed terms are versioned', async () => {
  const c = await as('kumar', 'POST', MINE, { ...DRAFT, title: 'Reject Then Fix' });
  const id = c.json.data.id;
  await as('kumar', 'POST', `${MINE}/${id}/images`, file('image', h.PNG, 'a.png', 'image/png'));
  await upload('kumar', id, 'ownership');
  await as('kumar', 'POST', `${MINE}/${id}/action`, { action: 'submit' });
  const r = await as('admin', 'POST', `/admin/investments/opportunities/${id}/decision`, { decision: 'reject', reason: 'Valuation report missing' });
  assert.equal(r.json.data.status, 'rejected');
  const seen = (await as('kumar', 'GET', `${MINE}/${id}`)).json.data;
  assert.equal(seen.reviewNote, 'Valuation report missing');
  assert.equal(seen.termsVersion, 1);
  const edit = await as('kumar', 'PUT', `${MINE}/${id}`, { terms: { ...DRAFT.terms, sharePercent: '12.5' } });
  assert.equal(edit.status, 200);
  assert.equal(edit.json.data.termsVersion, 2);
  assert.deepEqual(edit.json.data.termsHistory.map((t) => t.version), [1, 2]);
  assert.equal(edit.json.data.termsHistory[0].terms.sharePercent, '10');
  assert.equal((await as('kumar', 'POST', `${MINE}/${id}/action`, { action: 'submit' })).status, 200);
  assert.equal((await as('kumar', 'GET', `${MINE}/${id}`)).json.data.reviewNote, null);
});

test('KYC papers: encrypted, opened only by their owner and an admin', async () => {
  const up = await as('vikram', 'POST', '/investments/me/kyc', file('file', pdf, 'pan.pdf', 'application/pdf', { kind: 'kyc_identity' }));
  assert.equal(up.status, 201, up.text);
  const kid = up.json.data.id;
  assert.equal((await as('vikram', 'POST', '/investments/me/kyc', file('file', pdf, 'x.pdf', 'application/pdf', { kind: 'ownership' }))).status, 400); // not a KYC kind
  assert.equal((await as('vikram', 'GET', `/investments/me/kyc/${kid}/file`)).status, 200);
  for (const name of ['kumar', 'asha', 'ravi']) {
    assert.equal((await as(name, 'GET', `/investments/me/kyc/${kid}/file`)).status, 404, name);
    assert.equal((await as(name, 'GET', '/investments/me/kyc')).json.data.length, 0, name);
    assert.equal((await as(name, 'GET', `/admin/investments/kyc/${who.vikram._id}`)).status, 403, name);
    assert.equal((await as(name, 'GET', `/admin/investments/documents/${kid}/file`)).status, 403, name);
    // the opportunity routes cannot be used to reach a KYC paper either
  }
  const { id } = await published('kumar', { title: 'KYC Probe', projectName: 'KYC Probe' });
  assert.equal((await as('kumar', 'GET', `${MINE}/${id}/documents/${kid}/file`)).status, 404);
  assert.equal((await as('asha', 'GET', `/investments/opportunities/${id}/documents/${kid}/file`)).status, 404);
  assert.equal((await as('admin', 'GET', `/admin/investments/kyc/${who.vikram._id}`)).json.data.length, 1);
  const dl = await as('admin', 'GET', `/admin/investments/documents/${kid}/file`);
  assert.equal(dl.status, 200);
  assert.ok(dl.text.startsWith('%PDF'));
  assert.equal((await as('admin', 'POST', `/admin/investments/documents/${kid}/review`, { status: 'rejected' })).status, 400); // a reason is required
  assert.equal((await as('admin', 'POST', `/admin/investments/documents/${kid}/review`, { status: 'verified' })).json.data.status, 'verified');
  assert.equal((await as('vikram', 'DELETE', `/investments/me/kyc/${kid}`)).status, 409); // verified: replace, don't delete
  const log = (await as('admin', 'GET', `/admin/investments/audit?subject=${who.vikram._id}`)).json.data.map((e) => e.action);
  assert.ok(log.includes('kyc_uploaded') && log.includes('kyc_document_view') && log.includes('kyc_document_verified'));
});
