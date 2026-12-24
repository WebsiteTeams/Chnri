// Service providers end to end: onboarding, verification and documents, staff
// review, listings, the public microsite, enquiries and what stays private.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api, PNG } = h;
const AuditLog = require('../src/models/AuditLog');
const User = require('../src/models/User');
const ServiceOffering = require('../src/models/ServiceOffering');
const ServiceProviderProfile = require('../src/models/ServiceProviderProfile');
const ServiceProviderDocument = require('../src/models/ServiceProviderDocument');
const Lead = require('../src/models/Lead');

const t = {};
const u = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };

before(async () => {
  await h.start();
  await Promise.all([ServiceProviderProfile.init(), ServiceOffering.init()]);
  u.admin = await h.makeUser('admin');
  u.staff = await h.makeUser('employee', { managedPortals: ['service'] });
  u.staff2 = await h.makeUser('employee', { managedPortals: ['service'] });
  u.outsider = await h.makeUser('employee', { managedPortals: ['owner'] });
  for (const k of ['admin', 'staff', 'staff2', 'outsider']) t[k] = await h.login(u[k]);
});
after(h.stop);

const newProvider = async (key, extra = {}) => {
  u[key] = await h.makeUser('service', { approvalStatus: 'pending', ...extra });
  t[key] = await h.login(u[key]);
  return u[key];
};
const save = (key, body) => api('PUT', '/service-provider/profile', { token: t[key], body });
const upload = (key, type, fields = {}) => api('POST', '/service-provider/documents', { token: t[key], body: h.fileForm('file', PNG, 'image/png', `${type}.png`, { type, ...fields }) });
const submit = (key) => api('POST', '/service-provider/submit-for-review', { token: t[key] });
const profileOf = async (key) => ok(await api('GET', '/service-provider/profile', { token: t[key] })).data;
const docsOf = async (key) => ok(await api('GET', '/service-provider/documents', { token: t[key] })).data;
const staff = (method, key, path, body, as = 'staff') => api(method, `/admin/service-applications/${u[key]._id}${path}`, { token: t[as], body });
const detail = async (key, as = 'admin') => ok(await staff('GET', key, '', undefined, as)).data;
const enquiry = (serviceId, extra = {}) => api('POST', '/leads', { body: { name: 'Meera K', phone: '9812345678', service_id: serviceId, consent: true, ...extra } });

describe('onboarding', () => {
  test('one account and one profile; progress is saved and reloaded', async () => {
    const body = { name: 'Asha Rao', email: 'asha.rao@test.local', phone: '9000011111', password: h.PASSWORD, role: 'service' };
    ok(await api('POST', '/auth/register', { body }), 201);
    assert.equal((await api('POST', '/auth/register', { body })).status, 409);

    await newProvider('arch', { name: 'Asha Rao' });
    await Promise.all([profileOf('arch'), profileOf('arch'), profileOf('arch')]);
    assert.equal(await ServiceProviderProfile.countDocuments({ user: u.arch._id }), 1);
    ok(await save('arch', { category: 'architect' }));
    ok(await save('arch', { entity_type: 'individual', legal_entity_name: 'Asha Rao Studio', trade_name: 'ARS' }));
    const p = await profileOf('arch');
    assert.equal(p.legalEntityName, 'Asha Rao Studio');
    assert.equal(p.qualificationRequirement, 'required');
    // an emptied field is cleared, a category is not swapped
    ok(await save('arch', { trade_name: '' }));
    assert.ok(!(await profileOf('arch')).tradeName);
    assert.equal((await save('arch', { category: 'advocate' })).status, 409);
    assert.equal((await save('arch', { pan: 'NOTAPAN' })).status, 422);
  });

  test('the number typed beside a PAN card must be a real PAN', async () => {
    for (const bad of ['ABCDE1234F', 'ABC1E1234F', 'ABCPE12345', 'ABCPE1234', 'ABCPE1234FG', 'abcpe123', 'NOTAPAN', '1234567890']) {
      assert.equal((await upload('arch', 'pan', { id_number: bad })).status, 422, bad);
    }
    // lowercase is normalised, empty is allowed, and the rule only applies to the PAN card
    const doc = ok(await upload('arch', 'pan', { id_number: 'abcpe1234f' }), 201).data;
    assert.ok(doc.id);
    ok(await upload('arch', 'pan'), 201);
    for (const cat of ['C', 'H', 'F', 'A', 'T', 'B', 'L', 'J', 'G']) {
      ok(await upload('arch', 'pan', { id_number: `ABC${cat}E1234F` }), 201);
    }
  });

  test('submission needs identity and every required qualification document', async () => {
    assert.equal((await submit('arch')).status, 422);
    assert.equal((await upload('arch', 'membership_certificate')).status, 422, 'not an architect document');
    ok(await upload('arch', 'pan', { id_number: 'ABCPE1234F' }), 201);
    ok(await upload('arch', 'degree_certificate'), 201);
    assert.equal((await submit('arch')).status, 422, 'the degree is not the registration certificate');
    ok(await upload('arch', 'registration_certificate'), 201);
    ok(await submit('arch'));
    assert.equal((await submit('arch')).status, 409);
    assert.equal((await save('arch', { legal_entity_name: 'Changed' })).status, 409);
  });
});

describe('review', () => {
  test('queue, assignment and staff scope', async () => {
    const queue = ok(await api('GET', '/admin/service-applications?view=submitted', { token: t.staff }));
    assert.ok(queue.data.some((r) => r.userId === String(u.arch._id)));
    assert.equal(queue.counts.submitted, 1);
    assert.equal((await api('GET', '/admin/service-applications', { token: t.outsider })).status, 403);
    assert.equal((await staff('GET', 'arch', '', undefined, 'outsider')).status, 403);
    assert.equal((await staff('PUT', 'arch', '/assign', { reviewer_id: String(u.staff._id) })).status, 403, 'only an administrator assigns');
    assert.equal((await staff('PUT', 'arch', '/assign', { reviewer_id: String(u.outsider._id) }, 'admin')).status, 422);
    ok(await staff('PUT', 'arch', '/assign', { reviewer_id: String(u.staff._id), priority: 'high' }, 'admin'));
    assert.equal(ok(await api('GET', '/admin/service-applications?view=assigned&reviewer=me&priority=high&q=Asha', { token: t.staff })).data.length, 1);
    assert.equal((await staff('POST', 'arch', '/claim', undefined, 'staff2')).status, 409);
    assert.equal((await staff('PUT', 'arch', '/identity', { decision: 'verified' }, 'staff2')).status, 409);
    ok(await staff('POST', 'arch', '/start'));
    assert.equal((await detail('arch')).profile.lifecycleStatus, 'under_review');
  });

  test('decisions are written to the documents; a rejection needs a reason and a replacement', async () => {
    assert.equal((await staff('PUT', 'arch', '/approve')).status, 422);
    ok(await staff('PUT', 'arch', '/identity', { decision: 'verified', reason: 'PAN matches' }));
    let docs = await docsOf('arch');
    const pan = docs.find((d) => d.type === 'pan');
    assert.equal(pan.status, 'verified');
    assert.ok(pan.reviewedAt);
    assert.equal(pan.reviewNote, 'PAN matches');
    assert.ok(!('reviewedBy' in pan) && !('fileKey' in pan));

    const reg = docs.find((d) => d.type === 'registration_certificate');
    const review = (id, body) => api('PUT', `/admin/service-documents/${id}/review`, { token: t.staff, body });
    assert.equal((await review(reg.id, { decision: 'rejected' })).status, 422);
    ok(await review(reg.id, { decision: 'rejected', reason: 'Page is cut off' }));
    let p = await profileOf('arch');
    assert.equal(p.qualificationStatus, 'rejected');
    assert.equal(p.lifecycleStatus, 'resubmission_required');
    assert.equal((await submit('arch')).status, 422, 'the rejected file has not been replaced');

    ok(await upload('arch', 'registration_certificate'), 201);
    docs = await docsOf('arch');
    const versions = docs.filter((d) => d.type === 'registration_certificate');
    assert.deepEqual(versions.map((d) => [d.current, d.status]), [[true, 'submitted'], [false, 'rejected']]);
    assert.equal((await review(versions[1].id, { decision: 'verified' })).status, 409, 'history is not rewritten');
    ok(await submit('arch'));
    ok(await staff('PUT', 'arch', '/qualification', { decision: 'verified' }));
    ok(await staff('PUT', 'arch', '/approve'));

    p = await profileOf('arch');
    assert.equal(p.lifecycleStatus, 'active');
    const account = await User.findById(u.arch._id).lean();
    assert.equal(account.approvalStatus, 'approved');
    assert.equal(account.isVerified, true);
    for (const action of ['service_assigned', 'service_identity_review', 'service_document_review', 'service_provider_approve']) {
      assert.ok(await AuditLog.exists({ targetUser: u.arch._id, action }), action);
    }
  });

  test('an optional qualification can be reviewed and never blocks approval', async () => {
    await newProvider('interior');
    ok(await save('interior', { category: 'interior_designer', legal_entity_name: 'Nila Interiors' }));
    ok(await upload('interior', 'pan'), 201);
    ok(await upload('interior', 'membership_certificate'), 201);
    ok(await submit('interior'));
    ok(await staff('PUT', 'interior', '/identity', { decision: 'verified' }));
    ok(await staff('PUT', 'interior', '/qualification', { decision: 'rejected', reason: 'Expired membership' }));
    assert.equal((await profileOf('interior')).lifecycleStatus, 'under_review');
    ok(await staff('PUT', 'interior', '/approve'));

    await newProvider('pm');
    ok(await save('pm', { category: 'facility_management', legal_entity_name: 'Clean Co' }));
    ok(await upload('pm', 'pan'), 201);
    assert.equal((await upload('pm', 'degree_certificate')).status, 422);
    ok(await submit('pm'));
    assert.equal((await staff('PUT', 'pm', '/qualification', { decision: 'verified' })).status, 409);
  });

  test('rejecting and reopening an application', async () => {
    assert.equal((await staff('PUT', 'pm', '/reject', {})).status, 422);
    ok(await staff('PUT', 'pm', '/reject', { reason: 'Not a business we list' }));
    assert.equal((await upload('pm', 'pan')).status, 409);
    assert.equal((await api('POST', '/services', { token: t.pm, body: { title: 'Deep cleaning', category: 'Home Services' } })).status, 403);
    ok(await staff('PUT', 'pm', '/reopen'));
    assert.equal((await profileOf('pm')).lifecycleStatus, 'resubmission_required');
  });

  test('documents stay private and staff views are recorded', async () => {
    const doc = (await docsOf('arch'))[0];
    assert.equal((await api('GET', `/service-provider/documents/${doc.id}/file`, { token: t.interior })).status, 403);
    assert.equal((await api('GET', `/admin/service-documents/${doc.id}/file`, { token: t.outsider })).status, 403);
    assert.equal((await api('GET', `/admin/service-documents/${doc.id}/file`)).status, 401);
    assert.equal((await api('GET', `/admin/service-documents/${doc.id}/file`, { token: t.staff })).status, 200);
    assert.ok(await AuditLog.exists({ targetUser: u.arch._id, action: 'document_view' }));
    const seen = await detail('arch', 'staff');
    assert.ok(seen.documents.every((d) => !d.fileKey && d.idNumber !== 'ABCPE1234F'));
  });
});

describe('demo content', () => {
  test('every sample listing passes the same validation as a real one', () => {
    const { demoSite, DEMO_TITLES } = require('../src/db/serviceDemo');
    const { updateSchema } = require('../src/services/serviceListing');
    const NAMES = { processSteps: 'process_steps', serviceAreas: 'service_areas', workingHours: 'working_hours', providerName: 'provider_name', experienceYears: 'experience_years', brandColor: 'brand_color', pricingNote: 'pricing_note' };
    assert.equal(DEMO_TITLES.length, 8);
    for (const title of DEMO_TITLES) {
      const body = Object.fromEntries(Object.entries(demoSite(title)).map(([k, v]) => [NAMES[k] || k, v]));
      assert.doesNotThrow(() => updateSchema.parse(body), title);
      assert.ok(!('rating' in body), 'no invented ratings');
    }
  });
});

describe('listings and microsite', () => {
  const full = {
    title: 'Home design and approvals', category: 'Architecture', description: 'Plans, drawings and approvals.', tagline: 'Designed around you',
    price_from: 25000, price_unit: 'project', city: 'Chennai', provider_name: 'ARS Studio', brand_color: '#0e2a4e',
    cover_image: 'https://example.com/cover.jpg', gallery: ['https://example.com/1.jpg', '/uploads/2.jpg'],
    features: [{ title: 'Site visits', text: 'Weekly during construction' }], process_steps: [{ title: 'Brief' }, { title: 'Design' }],
    inclusions: ['Drawings', ''], service_areas: ['Adyar', 'Adyar', 'OMR'], working_hours: 'Mon to Sat',
    packages: [{ name: 'Basic', price: 25000, unit: 'per plan', text: 'Plans' }, { name: 'Full', price: '' }], faqs: [{ question: 'How long?', answer: 'Depends on scope.' }],
    pricing_note: 'Quoted after a site visit', contact: { website: 'https://example.com', location: 'Adyar, Chennai' }, social: { instagram: 'https://instagram.com/ars' },
  };

  test('only approved providers publish, within their profession', async () => {
    await newProvider('waiting');
    assert.equal((await api('POST', '/services', { token: t.waiting, body: full })).status, 403);
    const options = ok(await api('GET', '/services/mine/options', { token: t.arch })).data;
    assert.ok(options.can_publish && options.categories.includes('Architecture') && !options.categories.includes('Legal & Documentation'));
    assert.equal((await api('POST', '/services', { token: t.arch, body: { ...full, category: 'Legal & Documentation' } })).status, 422);
    assert.equal((await api('POST', '/services', { token: t.arch, body: { ...full, contact: { website: 'ftp://nowhere' } } })).status, 422);
    const made = ok(await api('POST', '/services', { token: t.arch, body: full }), 201).data;
    t.listing = made.id; t.slug = made.slug;
    assert.equal(made.rating, undefined);
    assert.equal((await ServiceOffering.findById(made.id).lean()).rating, undefined, 'no invented rating');
    t.second = ok(await api('POST', '/services', { token: t.arch, body: { title: 'Vaastu review of plans', category: 'Vaastu' } }), 201).data.id;
    ok(await api('POST', '/services', { token: t.interior, body: { title: 'Modular kitchens', category: 'Interior Design' } }), 201);
  });

  test('the microsite carries the saved content and nothing private', async () => {
    for (const key of [t.slug, t.listing]) assert.equal(ok(await api('GET', `/services/${key}`)).data.id, t.listing);
    const r = await api('GET', `/services/${t.slug}`);
    const s = ok(r).data;
    assert.equal(s.tagline, full.tagline);
    assert.equal(s.provider.name, 'ARS Studio');
    assert.equal(s.provider.verified, true);
    assert.equal(s.provider.profession, 'Architect');
    assert.equal(s.gallery.length, 2);
    assert.equal(s.features[0].title, 'Site visits');
    assert.equal(s.process_steps.length, 2);
    assert.deepEqual(s.inclusions, ['Drawings']);
    assert.deepEqual(s.service_areas, ['Adyar', 'OMR']);
    assert.equal(s.working_hours, 'Mon to Sat');
    assert.deepEqual(s.packages.map((p) => [p.name, p.price]), [['Basic', 25000], ['Full', null]]);
    assert.equal(s.faqs[0].answer, 'Depends on scope.');
    assert.deepEqual(s.related.map((x) => x.id), [t.second], 'only the same provider');
    for (const secret of [u.arch.email, 'ABCPE1234F', 'fileKey', 'passwordHash', 'rating', 'approval_status', 'Asha Rao Studio']) {
      assert.ok(!r.text.includes(secret), `exposes ${secret}`);
    }
    assert.equal(s.contact.email, null);
    ok(await api('PUT', `/services/${t.listing}`, { token: t.arch, body: { contact: { hide_account_phone: true } } }));
    const quiet = await api('GET', `/services/${t.slug}`);
    assert.ok(!quiet.text.includes(u.arch.phone), 'the account phone is hidden');
    ok(await api('PUT', `/services/${t.listing}`, { token: t.arch, body: { tagline: '', features: [], contact: full.contact } }));
    const cleared = ok(await api('GET', `/services/${t.slug}`)).data;
    assert.equal(cleared.tagline, null);
    assert.deepEqual(cleared.features, []);
  });

  test('ownership: no one else edits, reads the draft or deletes', async () => {
    assert.equal((await api('GET', `/services/mine/${t.listing}`, { token: t.interior })).status, 403);
    assert.equal((await api('PUT', `/services/${t.listing}`, { token: t.interior, body: { title: 'Taken over' } })).status, 403);
    assert.equal((await api('DELETE', `/services/${t.listing}`, { token: t.interior })).status, 403);
    assert.equal(ok(await api('GET', `/services/mine/${t.listing}`, { token: t.arch })).data.contact.location, 'Adyar, Chennai');
  });

  test('an enquiry reaches the owner once, with consent', async () => {
    assert.equal((await enquiry(t.listing, { consent: false })).status, 422);
    assert.ok((await enquiry(t.listing, { message: 'Need a plan' })).status < 300);
    assert.ok((await enquiry(t.listing, { message: 'Again' })).status < 300);
    const leads = await Lead.find({ service: t.listing }).lean();
    assert.equal(leads.length, 1);
    assert.equal(leads[0].source, 'service');
    assert.equal(String(leads[0].receiver), String(u.arch._id));
    const mine = ok(await api('GET', '/leads/mine', { token: t.arch }));
    assert.ok(JSON.stringify(mine).includes(full.title));
    assert.ok(!JSON.stringify(ok(await api('GET', '/leads/mine', { token: t.interior }))).includes('9812345678'));
    const board = ok(await api('GET', '/service-provider/dashboard', { token: t.arch })).data;
    assert.deepEqual(board.services, { total: 2, active: 2, inactive: 0 });
    assert.equal(board.enquiries.total, 1);
    assert.equal(board.enquiries.new, 1);
    assert.equal(board.verification.verified, true);
  });

  test('inactive listings are private, with a preview for the owner and their staff', async () => {
    ok(await api('PUT', `/services/${t.listing}`, { token: t.arch, body: { status: 'inactive' } }));
    assert.equal((await api('GET', `/services/${t.slug}`)).status, 404);
    assert.equal((await api('GET', `/services/${t.slug}?preview=true`)).status, 404);
    assert.equal((await api('GET', `/services/${t.slug}?preview=true`, { token: t.interior })).status, 404);
    assert.equal((await api('GET', `/services/${t.slug}?preview=true`, { token: t.outsider })).status, 404);
    assert.equal(ok(await api('GET', `/services/${t.slug}?preview=true`, { token: t.arch })).data.preview, true);
    ok(await api('GET', `/services/${t.slug}?preview=true`, { token: t.staff }));
    assert.equal((await enquiry(t.listing)).status, 404);
    assert.equal((await api('GET', `/services/share/${t.slug}`, { headers: { 'User-Agent': 'WhatsApp/2' } })).text.includes(full.title), false);
    ok(await api('PUT', `/services/${t.listing}`, { token: t.arch, body: { status: 'active' } }));
    const shared = await api('GET', `/services/share/${t.slug}`, { headers: { 'User-Agent': 'WhatsApp/2' } });
    assert.ok(shared.text.includes('og:title') && shared.text.includes(full.title));
  });

  const visible = async () => {
    const list = ok(await api('GET', `/services?provider=${u.arch._id}`));
    const page = await api('GET', `/services/${t.slug}`);
    const lead = await enquiry(t.listing, { phone: '9812300000' });
    return [list.total, page.status, lead.status < 300];
  };

  test('suspension and lost verification take listings offline', async () => {
    ok(await api('PUT', `/admin/users/${u.arch._id}/status`, { token: t.admin, body: { status: 'suspended' } }));
    assert.deepEqual(await visible(), [0, 404, false]);
    assert.equal((await api('POST', '/services', { token: t.arch, body: full })).status, 403);
    ok(await api('PUT', `/admin/users/${u.arch._id}/status`, { token: t.admin, body: { status: 'active' } }));
    assert.deepEqual(await visible(), [2, 200, true]);

    ok(await staff('PUT', 'arch', '/identity', { decision: 'rejected', reason: 'PAN does not match' }, 'admin'));
    assert.deepEqual(await visible(), [0, 404, false]);
    assert.equal((await api('PUT', `/services/${t.second}`, { token: t.arch, body: { status: 'active' } })).status, 403);
    assert.equal((await api('PUT', `/admin/users/${u.arch._id}/verify`, { token: t.admin, body: { is_verified: true } })).status, 409);
    const cats = ok(await api('GET', '/services/meta/categories')).data;
    assert.ok(!cats.some((c) => c.category === 'Architecture'));
  });

  test('changing a verified detail sends it back for checking', async () => {
    ok(await save('arch', { legal_entity_name: 'A different business' }));
    const p = await profileOf('arch');
    assert.equal(p.identityStatus, 'rejected', 'a rejected check stays rejected until a new upload');
    assert.equal(p.qualificationStatus, 'verified');
    ok(await save('arch', { professional_registration_number: 'CA/2030/1' }));
    assert.equal((await profileOf('arch')).qualificationStatus, 'submitted');
  });

  test('an administrator removing a listing is recorded', async () => {
    ok(await api('DELETE', `/admin/services/${t.second}`, { token: t.admin }));
    assert.ok(await AuditLog.exists({ targetUser: u.arch._id, action: 'service_delete' }));
    assert.ok(await ServiceProviderDocument.exists({ provider: u.arch._id }));
  });
});
