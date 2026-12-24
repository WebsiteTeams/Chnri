// Services platform, phase 3b: a home service business, its services and
// availability, public discovery, slots and the customer's cart.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api } = h;
const User = require('../src/models/User');
const HomeService = require('../src/models/HomeService');
const HomeServiceBusiness = require('../src/models/HomeServiceBusiness');
const ServiceProviderProfile = require('../src/models/ServiceProviderProfile');
const ServiceCart = require('../src/models/ServiceCart');
const homeLib = require('../src/services/servicesPlatform/home');

const t = {};
const u = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };
const day = (n) => homeLib.todayIST(new Date(Date.now() + n * 86400000));
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, open: '09:00', close: '17:00' }));

before(async () => {
  await h.start();
  await Promise.all([ServiceProviderProfile.init(), HomeServiceBusiness.init(), HomeService.init(), ServiceCart.init()]);
  u.staff = await h.makeUser('employee', { managedPortals: ['service'] });
  u.buyer = await h.makeUser('buyer');
  u.buyer2 = await h.makeUser('buyer');
  for (const k of ['staff', 'buyer', 'buyer2']) t[k] = await h.login(u[k]);
});
after(h.stop);

/** A provider already approved for the home division. */
async function homePro(key, { user = {}, profile = {} } = {}) {
  u[key] = await h.makeUser('service', user);
  await ServiceProviderProfile.create({ user: u[key]._id, legalEntityName: `${key} Works`, divisions: ['home'], homeStatus: 'active', identityStatus: 'verified', ...profile });
  t[key] = await h.login(u[key]);
}
const biz = (key, body) => api('PUT', '/home-services/me/business', { token: t[key], body });
const avail = (key, body) => api('PUT', '/home-services/me/availability', { token: t[key], body });
const addService = (key, body) => api('POST', '/home-services/me/services', { token: t[key], body });
const publish = (key) => api('POST', '/home-services/me/publish', { token: t[key] });
const slugOf = async (key) => (await HomeServiceBusiness.findOne({ user: u[key]._id })).slug;
const SERVICE = { category_key: 'plumbing', title: 'Tap and leak repair', description: 'Fix a leaking tap or pipe', pricing: { model: 'fixed', amount: 499 } };

/** A published business, built through the same API a provider uses. */
async function liveBusiness(key, { name = `${key} Services`, category = 'plumbing', areas = [{ city: 'Chennai' }], services = [SERVICE], slot = {} } = {}) {
  await homePro(key);
  ok(await biz(key, { business_name: name, about: 'Trusted local team', category_keys: [category], service_areas: areas }));
  ok(await avail(key, { working_hours: ALL_DAYS, lead_time_hours: 1, slot_minutes: 120, max_per_slot: 1, ...slot }));
  const made = [];
  for (const s of services) made.push(ok(await addService(key, { ...s, category_key: s.category_key || category }), 201).data);
  ok(await publish(key));
  return made;
}

describe('setting up a business', () => {
  test('only a home-division provider has one, and it is created once', async () => {
    await homePro('plumber');
    const first = ok(await api('GET', '/home-services/me/business', { token: t.plumber })).data;
    assert.equal(first.status, 'draft');
    assert.ok(first.publish_blockers.length >= 4);
    await Promise.all([1, 2, 3].map(() => api('GET', '/home-services/me/business', { token: t.plumber })));
    assert.equal(await HomeServiceBusiness.countDocuments({ user: u.plumber._id }), 1);
    assert.deepEqual(first.availability.working_hours.map((w) => w.closed), Array(7).fill(true));

    assert.equal((await api('GET', '/home-services/me/business')).status, 401);
    assert.equal((await api('GET', '/home-services/me/business', { token: t.buyer })).status, 403);
    await h.makeUser('service').then(async (x) => { u.proOnly = x; t.proOnly = await h.login(x); });
    assert.equal((await api('GET', '/home-services/me/business', { token: t.proOnly })).status, 403, 'not registered for home services');
  });

  test('business details are validated', async () => {
    assert.equal((await biz('plumber', { logo: 'javascript:alert(1)' })).status, 422);
    assert.equal((await biz('plumber', { category_keys: ['not_real'] })).status, 422);
    assert.equal((await biz('plumber', { service_areas: [{ city: 'Chennai', pincodes: ['12'] }] })).status, 422);
    assert.equal((await biz('plumber', { contact: { phone: 'abc' } })).status, 422);
    assert.equal((await biz('plumber', { business_name: 'x' })).status, 422);
    ok(await biz('plumber', { business_name: 'Kumar Plumbing', category_keys: ['plumbing', 'plumbing'], service_areas: [{ city: 'Chennai', localities: ['Adyar', 'Adyar'], pincodes: ['600020'] }] }));
    const b = await HomeServiceBusiness.findOne({ user: u.plumber._id });
    assert.deepEqual(b.categoryKeys, ['plumbing']);
    assert.deepEqual(b.serviceAreas[0].localities, ['Adyar']);
  });

  test('availability is validated', async () => {
    assert.equal((await avail('plumber', { slot_minutes: 45 })).status, 422);
    assert.equal((await avail('plumber', { max_per_slot: 0 })).status, 422);
    assert.equal((await avail('plumber', { blocked_dates: ['tomorrow'] })).status, 422);
    assert.equal((await avail('plumber', { working_hours: [{ day: 1, open: '18:00', close: '09:00' }] })).status, 422);
    assert.equal((await avail('plumber', { working_hours: [{ day: 1, open: '09:00', close: '17:00' }, { day: 1, open: '09:00', close: '17:00' }] })).status, 422);
    assert.equal((await avail('plumber', { working_hours: [{ day: 9, open: '09:00', close: '17:00' }] })).status, 422);
    const saved = ok(await avail('plumber', { working_hours: [{ day: 3, open: '10:00', close: '16:00' }, { day: 0, closed: true }], blocked_dates: ['2027-01-01', '2027-01-01'], max_per_slot: 2 })).data;
    assert.equal(saved.availability.working_hours[3].open, '10:00');
    assert.equal(saved.availability.working_hours[0].closed, true);
    assert.deepEqual(saved.availability.blocked_dates, ['2027-01-01']);
    assert.equal(saved.availability.max_per_slot, 2);
  });

  test('services: pricing models, validation, ownership', async () => {
    assert.equal((await addService('plumber', { ...SERVICE, pricing: { model: 'fixed', amount: 0 } })).status, 422);
    assert.equal((await addService('plumber', { ...SERVICE, pricing: { model: 'monthly', amount: 100 } })).status, 422);
    assert.equal((await addService('plumber', { ...SERVICE, pricing: { model: 'hourly', amount: 100, min_qty: 5, max_qty: 2 } })).status, 422);
    assert.equal((await addService('plumber', { ...SERVICE, category_key: 'nonsense' })).status, 422);
    assert.equal((await addService('plumber', { ...SERVICE, images: ['javascript:1'] })).status, 422);
    assert.equal((await addService('plumber', { category_key: 'plumbing' })).status, 422);

    const fixed = ok(await addService('plumber', { ...SERVICE, pricing: { model: 'fixed', amount: 499, max_qty: 9 } }), 201).data;
    assert.equal(fixed.pricing.max_qty, 1, 'a fixed price is one job');
    const hourly = ok(await addService('plumber', { ...SERVICE, title: 'Plumber by the hour', pricing: { model: 'hourly', amount: 350.5 } }), 201).data;
    assert.deepEqual([hourly.pricing.min_qty, hourly.pricing.max_qty, hourly.pricing.amount], [1, 12, 350.5]);
    assert.match(hourly.slug, /^plumber-by-the-hour/);

    ok(await api('PUT', `/home-services/me/services/${fixed.id}`, { token: t.plumber, body: { status: 'inactive', pricing: { model: 'fixed', amount: 550 } } }));
    assert.equal((await HomeService.findById(fixed.id)).pricing.amount, 550);

    await homePro('other');
    ok(await biz('other', { business_name: 'Other Works' }));
    assert.equal((await api('PUT', `/home-services/me/services/${fixed.id}`, { token: t.other, body: { title: 'Stolen' } })).status, 404);
    assert.equal((await api('DELETE', `/home-services/me/services/${fixed.id}`, { token: t.other })).status, 404);
    assert.equal((await api('PUT', '/home-services/me/services/nope', { token: t.other, body: { title: 'Stolen' } })).status, 404);
    assert.equal(ok(await api('GET', '/home-services/me/services', { token: t.other })).data.length, 0);
  });

  test('going live needs an approved division and a complete setup', async () => {
    const before = ok(await api('GET', '/home-services/me/business', { token: t.plumber })).data;
    assert.ok(before.publish_blockers.length === 0 || before.publish_blockers.every((x) => typeof x === 'string'));

    await homePro('waiting', { profile: { homeStatus: 'submitted' } });
    ok(await biz('waiting', { business_name: 'Waiting Works', category_keys: ['plumbing'], service_areas: [{ city: 'Chennai' }] }));
    ok(await avail('waiting', { working_hours: ALL_DAYS }));
    ok(await addService('waiting', SERVICE), 201);
    assert.equal((await publish('waiting')).status, 403, 'home services not approved yet');

    await homePro('bare', {});
    assert.equal((await publish('bare')).status, 422, 'nothing set up');

    await HomeService.updateMany({ user: u.plumber._id }, { status: 'inactive' });
    assert.equal((await publish('plumber')).status, 422, 'no active service');
    await HomeService.updateMany({ user: u.plumber._id }, { status: 'active' });
    ok(await avail('plumber', { working_hours: ALL_DAYS }));
    ok(await publish('plumber'));
    assert.equal((await HomeServiceBusiness.findOne({ user: u.plumber._id })).status, 'published');
  });
});

describe('discovery', () => {
  before(async () => {
    await liveBusiness('electro', { name: 'Volt Electricals', category: 'electrical', areas: [{ city: 'Madurai', pincodes: ['625001'] }], services: [{ title: 'Fan installation', pricing: { model: 'per_unit', amount: 250, unit_label: 'fan' } }, { title: 'Full house wiring check', pricing: { model: 'fixed', amount: 2500 } }] });
    await liveBusiness('cooler', { name: 'Cool Breeze AC', category: 'ac_services', areas: [{ city: 'Chennai' }, { city: 'Madurai' }], services: [{ title: 'AC deep clean', pricing: { model: 'fixed', amount: 899 } }] });
  });
  const names = async (qs) => ok(await api('GET', `/home-services/businesses${qs}`)).data.map((b) => b.business_name);

  test('businesses: search, category, city and pincode', async () => {
    const all = await names('');
    for (const n of ['Kumar Plumbing', 'Volt Electricals', 'Cool Breeze AC']) assert.ok(all.includes(n), n);
    assert.deepEqual(await names('?q=volt'), ['Volt Electricals']);
    assert.deepEqual(await names('?q=wiring'), ['Volt Electricals'], 'finds a business by its service');
    assert.deepEqual(await names('?category=ac_services'), ['Cool Breeze AC']);
    assert.ok((await names('?city=madurai')).includes('Volt Electricals'));
    assert.ok(!(await names('?city=madurai')).includes('Kumar Plumbing'));
    // a business that lists pincodes serves only those; one that lists none serves the whole city
    assert.ok((await names('?city=Madurai&pincode=625001')).includes('Volt Electricals'));
    assert.ok(!(await names('?city=Madurai&pincode=625999')).includes('Volt Electricals'));
    assert.ok((await names('?city=Madurai&pincode=625999')).includes('Cool Breeze AC'));
    assert.deepEqual(await names('?q=.*'), [], 'search text is not a pattern');
    const first = ok(await api('GET', '/home-services/businesses?q=volt')).data[0];
    assert.equal(first.starting_price, 250);
    assert.equal(first.service_count, 2);
    assert.ok(!('about' in first) && !('contact' in first));
  });

  test('services: filters, sort and pagination', async () => {
    const list = async (qs) => ok(await api('GET', `/home-services/services${qs}`)).data.map((s) => s.title);
    assert.ok((await list('')).includes('AC deep clean'));
    assert.deepEqual(await list('?price_min=2000'), ['Full house wiring check']);
    assert.ok(!(await list('?price_max=300')).includes('AC deep clean'));
    assert.deepEqual(await list('?model=per_unit'), ['Fan installation']);
    assert.deepEqual(await list('?category=ac_services'), ['AC deep clean']);
    assert.equal((await list('?sort=price_desc'))[0], 'Full house wiring check');
    assert.equal((await list('?sort=price_asc'))[0], 'Fan installation');
    assert.deepEqual(await list('?q=clean&city=Chennai'), ['AC deep clean']);
    assert.deepEqual(await list('?q=clean&city=Delhi'), []);
    const p = ok(await api('GET', '/home-services/services?limit=2'));
    assert.equal(p.data.length, 2);
    assert.ok(p.pages >= 2);
    assert.ok(p.data[0].business.slug && p.data[0].pricing.amount > 0);
  });

  test('a business page lists its active services and nothing private', async () => {
    const slug = await slugOf('electro');
    await HomeService.create({ business: (await HomeServiceBusiness.findOne({ slug }))._id, user: u.electro._id, categoryKey: 'electrical', title: 'Hidden job', slug: 'hidden-job', pricing: { model: 'fixed', amount: 1 }, status: 'inactive' });
    const page = ok(await api('GET', `/home-services/businesses/${slug}`)).data;
    assert.deepEqual(page.services.map((s) => s.title).sort(), ['Fan installation', 'Full house wiring check']);
    assert.equal(page.working_hours.length, 7);
    assert.deepEqual(page.reviews, { average: null, count: 0, items: [] });
    const raw = JSON.stringify(page);
    for (const secret of ['passwordHash', 'legalEntityName', 'identityStatus', String(u.electro._id), 'Hidden job']) assert.ok(!raw.includes(secret), `leaked ${secret}`);
    assert.equal(ok(await api('GET', `/home-services/services/${page.services[0].slug}`)).data.business.slug, slug);
  });

  test('suspended, unapproved, unpublished are not public; a preview is for the owner and staff', async () => {
    const slug = await slugOf('cooler');
    const gone = async () => (await api('GET', `/home-services/businesses/${slug}`)).status === 404 && !(await names('')).includes('Cool Breeze AC');
    await ServiceProviderProfile.updateOne({ user: u.cooler._id }, { homeStatus: 'suspended' });
    assert.ok(await gone(), 'division suspended');
    await ServiceProviderProfile.updateOne({ user: u.cooler._id }, { homeStatus: 'active' });
    await User.updateOne({ _id: u.cooler._id }, { status: 'suspended' });
    assert.ok(await gone(), 'user suspended');
    await User.updateOne({ _id: u.cooler._id }, { status: 'active', approvalStatus: 'rejected' });
    assert.ok(await gone(), 'account rejected');
    await User.updateOne({ _id: u.cooler._id }, { approvalStatus: 'pending' });
    assert.equal((await api('GET', `/home-services/businesses/${slug}`)).status, 200, 'a pending professional approval does not hide a home business');
    await User.updateOne({ _id: u.cooler._id }, { approvalStatus: 'approved' });

    ok(await api('POST', '/home-services/me/unpublish', { token: t.cooler }));
    assert.ok(await gone(), 'unpublished');
    const view = (token) => api('GET', `/home-services/businesses/${slug}?preview=1`, { token });
    assert.equal((await view()).status, 404);
    assert.equal((await view(t.buyer)).status, 404);
    assert.equal((await view(t.plumber)).status, 404);
    assert.equal(ok(await view(t.cooler)).data.preview, true);
    ok(await view(t.staff));
    ok(await publish('cooler'));
    assert.equal((await api('GET', `/home-services/businesses/${slug}`)).status, 200);
    assert.equal((await api('GET', '/home-services/businesses/no-such-business')).status, 404);
  });

  test('time slots: working hours, blocked dates, places left', async () => {
    const slug = await slugOf('plumber');
    const slots = (date) => api('GET', `/home-services/businesses/${slug}/slots?date=${date}`);
    const open = ok(await slots(day(3))).data;
    assert.deepEqual(open.slots.map((s) => [s.start, s.end]), [['09:00', '11:00'], ['11:00', '13:00'], ['13:00', '15:00'], ['15:00', '17:00']]);
    assert.ok(open.slots.every((s) => s.available && s.places_left === 2));

    ok(await avail('plumber', { blocked_dates: [day(3)] }));
    assert.deepEqual(ok(await slots(day(3))).data.slots, []);
    ok(await avail('plumber', { blocked_dates: [], working_hours: [{ day: 0, closed: true }, ...[1, 2, 3, 4, 5, 6].map((d) => ({ day: d, open: '09:00', close: '17:00' }))] }));
    const sunday = [3, 4, 5, 6, 7, 8, 9].map(day).find((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0);
    assert.deepEqual(ok(await slots(sunday)).data.slots, []);

    assert.equal((await slots('2026-02-30')).status, 422);
    assert.equal((await slots('soon')).status, 422);
    assert.equal((await api('GET', '/home-services/businesses/nobody/slots?date=2027-01-01')).status, 404);
    const past = ok(await slots(day(-1))).data.slots;
    assert.ok(past.every((s) => !s.available), 'yesterday cannot be booked');
  });
});

describe('the cart', () => {
  let plumbingFixed; let plumbingHourly; let voltFan;
  before(async () => {
    const biz1 = await HomeServiceBusiness.findOne({ user: u.plumber._id });
    plumbingFixed = (await HomeService.findOne({ business: biz1._id, title: 'Tap and leak repair' }))._id;
    plumbingHourly = (await HomeService.findOne({ business: biz1._id, title: 'Plumber by the hour' }))._id;
    voltFan = (await HomeService.findOne({ title: 'Fan installation' }))._id;
    await HomeService.updateOne({ _id: plumbingHourly }, { status: 'active' });
  });
  const add = (service, qty, token = t.buyer, extra = {}) => api('PUT', '/home-services/cart/items', { token, body: { service_id: String(service), qty, ...extra } });
  const view = (token = t.buyer) => api('GET', '/home-services/cart', { token });

  test('needs a signed-in customer and starts empty', async () => {
    assert.equal((await api('GET', '/home-services/cart')).status, 401);
    assert.equal((await api('PUT', '/home-services/cart/items', { body: { service_id: String(plumbingFixed) } })).status, 401);
    assert.deepEqual(ok(await view()).data.items, []);
  });

  test('adds with live prices, enforces quantities, removes and clears', async () => {
    const one = ok(await add(plumbingFixed, 1)).data;
    assert.equal(one.business.name, 'Kumar Plumbing');
    assert.equal(one.totals.total, 550);
    const two = ok(await add(plumbingHourly, 3)).data;
    assert.equal(two.items.length, 2);
    assert.equal(two.totals.total, 550 + 3 * 350.5);
    assert.equal((await add(plumbingHourly, 13)).status, 422, 'more than the service allows');
    assert.equal((await add(plumbingFixed, 5)).status, 200, 'a fixed price is always one job');
    assert.equal(ok(await view()).data.items.find((i) => String(i.service_id) === String(plumbingFixed)).qty, 1);
    assert.equal((await api('PUT', '/home-services/cart/items', { token: t.buyer, body: { service_id: 'nope' } })).status, 422);

    ok(await add(plumbingHourly, 0));
    assert.equal(ok(await view()).data.items.length, 1);
    ok(await api('DELETE', `/home-services/cart/items/${plumbingFixed}`, { token: t.buyer }));
    assert.deepEqual(ok(await view()).data.items, []);
    ok(await add(plumbingFixed, 1));
    ok(await api('DELETE', '/home-services/cart', { token: t.buyer }));
    assert.equal(await ServiceCart.countDocuments({ customer: u.buyer._id }), 0);
  });

  test('one business per cart, and carts are private', async () => {
    ok(await add(plumbingFixed, 1));
    const r = await add(voltFan, 2);
    assert.equal(r.status, 409);
    const swapped = ok(await add(voltFan, 2, t.buyer, { replace_cart: true })).data;
    assert.equal(swapped.business.name, 'Volt Electricals');
    assert.equal(swapped.totals.total, 500);
    assert.deepEqual(ok(await view(t.buyer2)).data.items, []);
  });

  test('you cannot book yourself, and an unavailable service is flagged', async () => {
    assert.equal((await add(plumbingFixed, 1, t.plumber)).status, 422);
    ok(await add(plumbingFixed, 1, t.buyer2));
    await HomeService.updateOne({ _id: plumbingFixed }, { status: 'inactive' });
    const v = ok(await view(t.buyer2)).data;
    assert.ok(v.items[0].unavailable);
    assert.ok(v.issues.length);
    assert.equal(v.totals.total, 0);
    assert.equal((await add(plumbingFixed, 1, t.buyer2)).status, 404, 'an inactive service cannot be added');
    await HomeService.updateOne({ _id: plumbingFixed }, { status: 'active' });
  });
});
