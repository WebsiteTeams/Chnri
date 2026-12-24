// Services platform, phase 3a: professional portfolios, their projects, what
// the public may see, and enquiries that arrive as leads.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api } = h;
const User = require('../src/models/User');
const Lead = require('../src/models/Lead');
const Notification = require('../src/models/Notification');
const ProfessionalProfile = require('../src/models/ProfessionalProfile');
const ProfessionalProject = require('../src/models/ProfessionalProject');
const ServiceOffering = require('../src/models/ServiceOffering');
const ServiceProviderProfile = require('../src/models/ServiceProviderProfile');

const t = {};
const u = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };

before(async () => {
  await h.start();
  await Promise.all([ServiceProviderProfile.init(), ProfessionalProfile.init(), Lead.init()]);
  u.staff = await h.makeUser('employee', { managedPortals: ['service'] });
  u.buyer = await h.makeUser('buyer');
  for (const k of ['staff', 'buyer']) t[k] = await h.login(u[k]);
});
after(h.stop);

/** A verified, approved professional. */
async function pro(key, { category = 'architect', user = {}, profile = {} } = {}) {
  u[key] = await h.makeUser('service', user);
  await ServiceProviderProfile.create({
    user: u[key]._id, category, legalEntityName: `${key} Studio`, lifecycleStatus: 'active',
    identityStatus: 'verified', qualificationStatus: 'verified', ...profile,
  });
  t[key] = await h.login(u[key]);
}

const FULL = {
  display_name: 'Asha Rao', designation: 'Principal Architect', headline: 'Homes designed around how you live',
  about: 'Twenty years of residential architecture across Chennai and Coimbatore, from compact apartments to independent villas.',
  category_keys: ['architect'], expertise: ['Residential design', 'Vaastu planning'],
  service_locations: [{ city: 'Chennai', localities: ['Adyar', 'Velachery'] }],
  consultation: { modes: ['call', 'video'], availability_text: 'Weekdays 10am to 6pm', fee: 1500, fee_unit: 'per hour', free_first_call: true },
  qualifications: [{ title: 'B.Arch', institution: 'Anna University', year: 2004, credential_no: 'CA/2004/12345' }],
  experience: [{ role: 'Principal', organisation: 'Rao & Associates', from_year: 2010, summary: 'Leads a team of 8' }],
  services: [{ title: 'Full home design', description: 'Concept to handover', fee_from: 50000, fee_unit: 'per project' }],
  experience_years: 20, contact: { phone: '9876501234', hide_phone: false },
};
const save = (key, body) => api('PUT', '/professional-services/me/profile', { token: t[key], body });
const publish = (key) => api('POST', '/professional-services/me/publish', { token: t[key] });
const detail = (slug, token) => api('GET', `/professional-services/${slug}`, { token });
const slugOf = async (key) => (await ProfessionalProfile.findOne({ user: u[key]._id })).slug;
const live = async (key, extra = {}) => { await pro(key); ok(await save(key, { ...FULL, ...extra })); ok(await publish(key)); return slugOf(key); };

describe('owning a portfolio', () => {
  test('only a professional-division provider has one, and it is created once', async () => {
    await pro('draft');
    const first = ok(await api('GET', '/professional-services/me/profile', { token: t.draft })).data;
    assert.equal(first.status, 'draft');
    assert.match(first.slug, /^test-service/);
    assert.ok(first.publish_blockers.length > 0);
    await Promise.all([1, 2, 3].map(() => api('GET', '/professional-services/me/profile', { token: t.draft })));
    assert.equal(await ProfessionalProfile.countDocuments({ user: u.draft._id }), 1);

    assert.equal((await api('GET', '/professional-services/me/profile')).status, 401);
    assert.equal((await api('GET', '/professional-services/me/profile', { token: t.buyer })).status, 403);

    await pro('homey');
    await ServiceProviderProfile.updateOne({ user: u.homey._id }, { divisions: ['home'] });
    assert.equal((await api('GET', '/professional-services/me/profile', { token: t.homey })).status, 403);
  });

  test('input is validated: addresses, categories, phones and sizes', async () => {
    assert.equal((await save('draft', { cover_image: 'javascript:alert(1)' })).status, 422);
    assert.equal((await save('draft', { photo: 'ftp://x.test/a.png' })).status, 422);
    assert.equal((await save('draft', { category_keys: ['not_a_category'] })).status, 422);
    assert.equal((await save('draft', { contact: { phone: 'call me' } })).status, 422);
    assert.equal((await save('draft', { contact: { email: 'nope' } })).status, 422);
    assert.equal((await save('draft', { brand_color: 'red' })).status, 422);
    assert.equal((await save('draft', { consultation: { modes: ['smoke-signal'] } })).status, 422);
    assert.equal((await save('draft', { expertise: Array.from({ length: 21 }, (_, i) => `skill ${i}`) })).status, 422);
    assert.equal((await save('draft', { about: 'x'.repeat(5001) })).status, 422);
    ok(await save('draft', { cover_image: '/uploads/cover.jpg', category_keys: ['architect', 'architect'] }));
    assert.deepEqual((await ProfessionalProfile.findOne({ user: u.draft._id })).categoryKeys, ['architect'], 'duplicates are folded');
  });

  test('publishing needs verification, an approved account and a complete portfolio', async () => {
    assert.equal((await publish('draft')).status, 422, 'the portfolio is incomplete');
    ok(await save('draft', FULL));
    ok(await publish('draft'));

    await pro('unverified', { profile: { lifecycleStatus: 'submitted', identityStatus: 'under_review', qualificationStatus: 'under_review' } });
    ok(await save('unverified', FULL));
    assert.equal((await publish('unverified')).status, 403);

    await pro('pending', { user: { approvalStatus: 'pending' } });
    ok(await save('pending', FULL));
    assert.equal((await publish('pending')).status, 403);
    assert.equal((await ProfessionalProfile.findOne({ user: u.pending._id })).status, 'draft');
  });
});

describe('what the public sees', () => {
  test('a published portfolio is a full page, without anything private', async () => {
    const slug = await slugOf('draft');
    const page = ok(await detail(slug)).data;
    assert.equal(page.display_name, 'Asha Rao');
    assert.equal(page.verified, true);
    assert.equal(page.profession, 'Architect');
    assert.deepEqual(page.categories, [{ key: 'architect', label: 'Architect' }]);
    assert.equal(page.consultation.fee, 1500);
    assert.equal(page.service_locations[0].city, 'Chennai');
    assert.equal(page.contact.phone, '9876501234');
    assert.deepEqual(page.reviews, { average: null, count: 0, items: [] });
    assert.ok(page.credentials.some((c) => c.title === 'Identity checked'));
    assert.deepEqual(page.qualifications, [{ title: 'B.Arch', institution: 'Anna University', year: 2004 }]);
    const raw = JSON.stringify(page);
    for (const secret of ['CA/2004/12345', 'credential_no', 'credentialNo', 'passwordHash', 'legalEntityName', 'draft Studio', String(u.draft._id)]) assert.ok(!raw.includes(secret), `leaked ${secret}`);
  });

  test('a phone number can be hidden', async () => {
    await live('shy', { contact: { phone: '9000000001', hide_phone: true }, display_name: 'Shy Studio' });
    const page = ok(await detail(await slugOf('shy'))).data;
    assert.equal(page.contact.phone, null);
    assert.ok(!JSON.stringify(page).includes('9000000001'));
  });

  test('a provider\'s own approved listings appear on the portfolio', async () => {
    await live('lister', { display_name: 'Lister Studio' });
    await ServiceOffering.create({ user: u.lister._id, title: 'Villa design package', slug: `villa-${Date.now()}`, category: 'Architecture', status: 'active' });
    await ServiceOffering.create({ user: u.lister._id, title: 'Hidden package', slug: `hidden-${Date.now()}`, category: 'Architecture', status: 'inactive' });
    const page = ok(await detail(await slugOf('lister'))).data;
    assert.deepEqual(page.listings.map((l) => l.title), ['Villa design package']);
    assert.ok(page.listings.every((l) => l.provider_phone === undefined));
  });

  test('list search and filters', async () => {
    await live('chennai', { display_name: 'Chennai Valuers', headline: 'Bank-approved valuation reports', expertise: ['Valuation'], service_locations: [{ city: 'Chennai' }], consultation: { modes: ['visit'] }, experience_years: 5 });
    await live('madurai', { display_name: 'Madurai Designs', headline: 'Interiors for compact homes', expertise: ['Interiors'], service_locations: [{ city: 'Madurai' }], consultation: { modes: ['chat'] }, experience_years: 30 });
    const names = async (qs) => ok(await api('GET', `/professional-services${qs}`)).data.map((p) => p.display_name);

    assert.ok((await names('')).includes('Madurai Designs') && (await names('')).includes('Asha Rao'));
    assert.deepEqual(await names('?q=valuation'), ['Chennai Valuers']);
    assert.deepEqual(await names('?q=compact'), ['Madurai Designs']);
    assert.ok(!(await names('?city=madurai')).includes('Chennai Valuers'));
    assert.deepEqual(await names('?city=Madurai'), ['Madurai Designs']);
    assert.deepEqual(await names('?mode=chat'), ['Madurai Designs']);
    assert.equal((await names('?q=')).length, (await names('')).length);
    assert.equal((await names('?category=advocate')).length, 0);
    assert.equal((await names('?sort=experience'))[0], 'Madurai Designs');
    assert.deepEqual(await names('?q=.*'), [], 'search text is not a pattern');

    const page = ok(await api('GET', '/professional-services?limit=2&page=1'));
    assert.equal(page.data.length, 2);
    assert.ok(page.total >= 4 && page.pages >= 2);
    const card = page.data[0];
    assert.ok(!('about' in card) && !('contact' in card), 'a card is not the whole page');
  });

  test('suspended, unapproved, unpublished and drafts are not public', async () => {
    const hidden = async (slug) => (await detail(slug)).status === 404 && !JSON.stringify(ok(await api('GET', '/professional-services?limit=60')).data).includes(slug);

    const slug = await slugOf('chennai');
    await User.updateOne({ _id: u.chennai._id }, { status: 'suspended' });
    assert.ok(await hidden(slug), 'suspended');
    await User.updateOne({ _id: u.chennai._id }, { status: 'active', approvalStatus: 'pending' });
    assert.ok(await hidden(slug), 'approval withdrawn');
    await User.updateOne({ _id: u.chennai._id }, { approvalStatus: 'approved' });
    assert.equal((await detail(slug)).status, 200);

    await ServiceProviderProfile.updateOne({ user: u.chennai._id }, { lifecycleStatus: 'suspended' });
    assert.ok(await hidden(slug), 'verification suspended');
    await ServiceProviderProfile.updateOne({ user: u.chennai._id }, { lifecycleStatus: 'active' });

    ok(await api('POST', '/professional-services/me/unpublish', { token: t.chennai }));
    assert.ok(await hidden(slug), 'unpublished');
    ok(await publish('chennai'));
    assert.equal((await detail(slug)).status, 200);

    assert.ok(await hidden(await slugOf('unverified')), 'never published');
    assert.equal((await detail('does-not-exist')).status, 404);
    assert.equal((await detail('Bad%20Slug!')).status, 404);
  });

  test('a preview is for the owner and their staff only', async () => {
    const slug = await slugOf('pending');
    const view = (token) => api('GET', `/professional-services/${slug}?preview=1`, { token });
    assert.equal((await view()).status, 404);
    assert.equal((await view(t.buyer)).status, 404);
    assert.equal((await view(t.draft)).status, 404, 'another provider');
    const own = ok(await view(t.pending));
    assert.equal(own.data.preview, true);
    assert.equal(own.data.verified, false);
    ok(await view(t.staff));
    assert.equal((await api('GET', `/professional-services/${slug}`, { token: t.pending })).status, 404, 'without the preview flag it is just not public');
  });
});

describe('projects', () => {
  const project = (key, body) => api('POST', '/professional-services/me/projects', { token: t[key], body });

  test('the owner manages them; the public sees only published ones', async () => {
    const created = ok(await project('draft', { title: 'Lakeview Villa', description: 'A 4,200 sq ft home', location: 'Chennai', year: 2022, category_key: 'architect', images: ['/uploads/a.jpg', '/uploads/b.jpg'] }), 201).data;
    assert.equal(created.cover_image, '/uploads/a.jpg');
    assert.equal(created.status, 'published');
    const hiddenOne = ok(await project('draft', { title: 'Work in progress', status: 'draft' }), 201).data;

    const page = ok(await detail(await slugOf('draft'))).data;
    assert.deepEqual(page.projects.map((p) => p.title), ['Lakeview Villa']);
    assert.equal(page.project_count, 1);
    assert.ok(!JSON.stringify(page).includes('Work in progress'));
    assert.equal(ok(await api('GET', '/professional-services/me/projects', { token: t.draft })).data.length, 2);

    const edited = ok(await api('PUT', `/professional-services/me/projects/${hiddenOne.id}`, { token: t.draft, body: { status: 'published', title: 'Courtyard House' } })).data;
    assert.equal(edited.title, 'Courtyard House');
    assert.equal(ok(await detail(await slugOf('draft'))).data.projects.length, 2);

    ok(await api('DELETE', `/professional-services/me/projects/${created.id}`, { token: t.draft }));
    assert.equal(await ProfessionalProject.countDocuments({ user: u.draft._id }), 1);
  });

  test('nobody else can read, change or delete them', async () => {
    const mine = (await ProfessionalProject.findOne({ user: u.draft._id }))._id;
    assert.equal((await api('PUT', `/professional-services/me/projects/${mine}`, { token: t.shy, body: { title: 'Stolen' } })).status, 404);
    assert.equal((await api('DELETE', `/professional-services/me/projects/${mine}`, { token: t.shy })).status, 404);
    assert.equal((await api('PUT', '/professional-services/me/projects/not-an-id', { token: t.shy, body: { title: 'Stolen' } })).status, 404);
    assert.equal((await api('POST', '/professional-services/me/projects', { body: { title: 'Anon project' } })).status, 401);
    assert.equal((await ProfessionalProject.findById(mine)).title, 'Courtyard House');
    assert.equal(ok(await api('GET', '/professional-services/me/projects', { token: t.shy })).data.length, 0);
  });

  test('projects are validated', async () => {
    assert.equal((await project('draft', { title: 'x' })).status, 422);
    assert.equal((await project('draft', { title: 'Valid title', images: Array.from({ length: 13 }, (_, i) => `/uploads/${i}.jpg`) })).status, 422);
    assert.equal((await project('draft', { title: 'Valid title', images: ['javascript:alert(1)'] })).status, 422);
    assert.equal((await project('draft', { title: 'Valid title', category_key: 'nonsense' })).status, 422);
    assert.equal((await project('draft', { title: 'Valid title', year: 1800 })).status, 422);
  });
});

describe('enquiries', () => {
  const enquire = (body, token, ip) => api('POST', '/service-enquiries', { token, ip, body: { name: 'Meera K', phone: '9812345678', consent: true, ...body } });

  test('a visitor can ask, and it arrives as a lead for the provider', async () => {
    const slug = await slugOf('draft');
    assert.equal((await enquire({ professional: slug, consent: undefined })).status, 422, 'consent is required');
    assert.equal((await enquire({ professional: slug, phone: '12345' })).status, 422);
    assert.equal((await enquire({ professional: slug, enquiry_type: 'booking' })).status, 422);
    assert.equal((await enquire({ professional: 'nobody' })).status, 404);
    assert.equal((await enquire({ professional: await slugOf('unverified') })).status, 404, 'not live');
    assert.equal((await enquire({ professional: slug, preferred_at: '2020-01-01T10:00:00Z' })).status, 422, 'a time in the past');

    const soon = new Date(Date.now() + 2 * 86400000).toISOString();
    const r = await enquire({ professional: slug, message: 'Need a 3BHK design', enquiry_type: 'consultation', preferred_mode: 'video', preferred_at: soon });
    assert.equal(r.status, 201, r.text);
    const lead = await Lead.findOne({ receiver: u.draft._id, phone: '9812345678' });
    assert.equal(lead.source, 'service');
    assert.equal(String(lead.professional), String((await ProfessionalProfile.findOne({ user: u.draft._id }))._id));
    assert.equal(lead.enquiryType, 'consultation');
    assert.equal(lead.preferredMode, 'video');
    assert.equal(lead.message, 'Need a 3BHK design');
    assert.ok(lead.consentAt);
    assert.ok(await Notification.exists({ user: u.draft._id, kind: 'service', title: /consultation request/ }));
  });

  test('asking twice is one lead; asking two professionals is two', async () => {
    const slug = await slugOf('draft');
    assert.equal((await enquire({ professional: slug, message: 'Following up' })).status, 200);
    assert.equal(await Lead.countDocuments({ receiver: u.draft._id, phone: '9812345678' }), 1);

    assert.equal((await enquire({ professional: await slugOf('shy') })).status, 201);
    assert.equal((await enquire({ professional: await slugOf('lister') })).status, 201);
    assert.equal(await Lead.countDocuments({ phone: '9812345678', professional: { $ne: null } }), 3);
  });

  test('a professional cannot enquire with themselves', async () => {
    assert.equal((await enquire({ professional: await slugOf('draft') }, t.draft)).status, 422);
  });

  test('the provider sees theirs; nobody else does', async () => {
    const mine = ok(await api('GET', '/service-enquiries/mine', { token: t.draft }));
    assert.equal(mine.total, 1);
    assert.equal(mine.data[0].enquiry_type, 'consultation');
    assert.equal(mine.data[0].phone, '9812345678');
    assert.equal(ok(await api('GET', '/service-enquiries/mine?type=quote', { token: t.draft })).total, 0);
    assert.equal(ok(await api('GET', '/service-enquiries/mine?type=consultation', { token: t.draft })).total, 1);
    assert.equal(ok(await api('GET', '/service-enquiries/mine', { token: t.madurai })).total, 0);
    assert.equal((await api('GET', '/service-enquiries/mine')).status, 401);
    assert.equal((await api('GET', '/service-enquiries/mine', { token: t.buyer })).status, 403);
  });

  test('a signed-in sender sees what they sent, and not the provider\'s notes', async () => {
    const slug = await slugOf('madurai');
    ok(await enquire({ professional: slug, name: 'Buyer B', phone: '9700000001', message: 'Hello' }, t.buyer), 201);
    const sent = ok(await api('GET', '/service-enquiries/sent', { token: t.buyer }));
    assert.equal(sent.total, 1);
    assert.equal(sent.data[0].professional.slug, slug);
    assert.equal(sent.data[0].message, 'Hello');
    const raw = JSON.stringify(sent);
    for (const hidden of ['score', 'notes', 'temperature', 'telecalling', 'receiver']) assert.ok(!raw.includes(hidden), `leaked ${hidden}`);
    assert.equal(ok(await api('GET', '/service-enquiries/sent', { token: t.madurai })).total, 0);
    assert.equal((await api('GET', '/service-enquiries/sent')).status, 401);
  });

  test('the existing leads board still shows these to the provider', async () => {
    const board = ok(await api('GET', '/leads/mine', { token: t.draft }));
    const rows = board.data || board.leads || [];
    assert.ok(rows.some((l) => l.phone === '9812345678'));
  });
});
