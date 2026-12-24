// Services platform, phase 3b: booking a home service end to end — slots and
// capacity, every status change, payments, disputes, reviews and reports.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { ObjectId } = require('mongoose').Types;

const { api } = h;
const Lead = require('../src/models/Lead');
const Notification = require('../src/models/Notification');
const ServiceBooking = require('../src/models/ServiceBooking');
const ServiceSlot = require('../src/models/ServiceSlot');
const ServicePayment = require('../src/models/ServicePayment');
const ServiceReview = require('../src/models/ServiceReview');
const HomeService = require('../src/models/HomeService');
const HomeServiceBusiness = require('../src/models/HomeServiceBusiness');
const ProfessionalProfile = require('../src/models/ProfessionalProfile');
const ServiceProviderProfile = require('../src/models/ServiceProviderProfile');
const AuditLog = require('../src/models/AuditLog');
const bookingLib = require('../src/services/servicesPlatform/booking');
const homeLib = require('../src/services/servicesPlatform/home');

const t = {};
const u = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };
const day = (n) => homeLib.todayIST(new Date(Date.now() + n * 86400000));
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, open: '09:00', close: '17:00' }));
const ADDRESS = { name: 'Meera K', phone: '9812345678', line1: '14, Lake View Road', locality: 'Adyar', city: 'Chennai', pincode: '600020' };
let svc;

before(async () => {
  await h.start();
  await Promise.all([ServiceBooking.init(), ServiceSlot.init(), ServiceReview.init(), ServiceProviderProfile.init()]);
  u.admin = await h.makeUser('admin');
  u.staff = await h.makeUser('employee', { managedPortals: ['service'] });
  u.outsider = await h.makeUser('employee', { managedPortals: ['owner'] });
  for (const k of ['admin', 'staff', 'outsider']) t[k] = await h.login(u[k]);
  for (const k of ['c1', 'c2', 'c3', 'c4', 'c5']) { u[k] = await h.makeUser('buyer'); t[k] = await h.login(u[k]); }

  u.pro = await h.makeUser('service');
  await ServiceProviderProfile.create({ user: u.pro._id, legalEntityName: 'Kumar Works', divisions: ['home'], homeStatus: 'active', identityStatus: 'verified' });
  t.pro = await h.login(u.pro);
  ok(await api('PUT', '/home-services/me/business', { token: t.pro, body: { business_name: 'Kumar Plumbing', category_keys: ['plumbing'], service_areas: [{ city: 'Chennai', pincodes: ['600020', '600028'] }], contact: { phone: '9000011111' } } }));
  ok(await api('PUT', '/home-services/me/availability', { token: t.pro, body: { working_hours: ALL_DAYS, lead_time_hours: 1, slot_minutes: 120, max_per_slot: 1 } }));
  svc = {};
  const defs = {
    fixed: { title: 'Tap repair', pricing: { model: 'fixed', amount: 500 } },
    hourly: { title: 'Plumber by the hour', pricing: { model: 'hourly', amount: 300, max_qty: 5 } },
    unit: { title: 'Point installation', pricing: { model: 'per_unit', amount: 199.5, unit_label: 'point', max_qty: 10 } },
  };
  for (const [k, s] of Object.entries(defs)) svc[k] = ok(await api('POST', '/home-services/me/services', { token: t.pro, body: { category_key: 'plumbing', ...s } }), 201).data;
  ok(await api('POST', '/home-services/me/publish', { token: t.pro }));
  u.business = await HomeServiceBusiness.findOne({ user: u.pro._id });
  u.other = await h.makeUser('service');
  t.other = await h.login(u.other);
});
after(h.stop);

let nextDay = 2;
/** A date nobody has used yet, so tests do not compete for slots. */
const freshDay = () => day(nextDay++);
const book = (token, body = {}) => api('POST', '/service-bookings', { token, body: { items: [{ service_id: svc.fixed.id }], address: ADDRESS, date: day(2), slot_start: '09:00', ...body } });
const act = (id, action, token, body) => api('POST', `/service-bookings/${id}/${action}`, { token, body });
const get = (id, token) => api('GET', `/service-bookings/${id}`, { token });
const fresh = async (token = t.c1, body = {}) => ok(await book(token, { date: freshDay(), ...body }), 201).data;
const slotCount = async (date, start = '09:00') => (await ServiceSlot.findOne({ business: u.business._id, date, start }))?.count || 0;

describe('making a booking', () => {
  test('needs a signed-in customer and valid details', async () => {
    assert.equal((await book()).status, 401);
    assert.equal((await book(t.c1, { address: { ...ADDRESS, pincode: '60' } })).status, 422);
    assert.equal((await book(t.c1, { address: { ...ADDRESS, phone: '12' } })).status, 422);
    assert.equal((await book(t.c1, { date: 'tomorrow' })).status, 422);
    assert.equal((await book(t.c1, { slot_start: '25:00' })).status, 422);
    assert.equal((await book(t.c1, { items: [] })).status, 422);
    assert.equal((await book(t.c1, { items: [{ service_id: 'x' }] })).status, 422);
    assert.equal((await book(t.c1, { payment_mode: 'online' })).status, 422, 'no gateway yet');
    assert.equal((await book(t.c1, { items: undefined })).status, 422, 'an empty cart');
  });

  test('rules about the place and the time', async () => {
    assert.equal((await book(t.c1, { address: { ...ADDRESS, city: 'Mumbai' } })).status, 422, 'not served');
    assert.equal((await book(t.c1, { address: { ...ADDRESS, pincode: '600999' } })).status, 422, 'pincode not served');
    assert.equal((await book(t.c1, { slot_start: '09:30' })).status, 422, 'not a slot');
    assert.equal((await book(t.c1, { slot_start: '17:00' })).status, 422, 'after closing');
    assert.equal((await book(t.c1, { date: day(-1) })).status, 422, 'yesterday');
    assert.equal((await book(t.c1, { date: day(90) })).status, 422, 'too far ahead');
    assert.equal((await book(t.pro)).status, 422, 'own business');
    assert.equal((await book(t.c1, { items: [{ service_id: '5f1d7f3b9d3e2a1b2c3d4e5f' }] })).status, 404, 'no such business');
    assert.equal(await ServiceBooking.countDocuments(), 0, 'nothing was created by the refusals');
    const inactive = ok(await api('POST', '/home-services/me/services', { token: t.pro, body: { category_key: 'plumbing', title: 'Paused job', pricing: { model: 'fixed', amount: 10 }, status: 'inactive' } }), 201).data;
    assert.equal((await book(t.c1, { items: [{ service_id: inactive.id }] })).status, 422);
  });

  test('the price is the server\'s: each pricing model, rounded, and the request cannot set it', async () => {
    const date = freshDay();
    const b = ok(await book(t.c1, {
      date, totals: { total: 1 }, items: [{ service_id: svc.fixed.id, qty: 9, unit_price: 1 }, { service_id: svc.hourly.id, qty: 3 }, { service_id: svc.unit.id, qty: 3 }],
    }), 201).data;
    assert.deepEqual(b.items.map((i) => [i.title, i.qty, i.unit_price, i.line_total]), [['Tap repair', 1, 500, 500], ['Plumber by the hour', 3, 300, 900], ['Point installation', 3, 199.5, 598.5]]);
    assert.deepEqual(b.totals, { subtotal: 1998.5, fee: 0, total: 1998.5 });
    assert.match(b.booking_no, /^HB-\d{4}-[0-9A-F]{8}$/);
    assert.equal(b.status, 'pending');
    assert.equal(b.payment.mode, 'pay_after_service');
    assert.deepEqual(b.schedule, { date, slot_start: '09:00', slot_end: '11:00' });
    assert.equal(b.provider, null, 'the customer sees no provider contact until it is accepted');
    assert.equal(await slotCount(date), 1);
    assert.ok(await Notification.exists({ user: u.pro._id, kind: 'service', title: 'New booking request' }));

    assert.equal((await book(t.c2, { date: freshDay(), items: [{ service_id: svc.hourly.id, qty: 6 }] })).status, 422, 'over the hourly maximum');
    assert.equal((await book(t.c2, { date: freshDay(), items: [{ service_id: svc.fixed.id }, { service_id: svc.fixed.id }] })).status, 422, 'a service twice');
  });

  test('a later price change does not touch an existing booking', async () => {
    const b = await fresh(t.c1);
    await HomeService.updateOne({ _id: svc.fixed.id }, { 'pricing.amount': 900, title: 'Renamed' });
    const again = ok(await get(b.id, t.c1)).data;
    assert.deepEqual([again.items[0].title, again.items[0].unit_price, again.totals.total], ['Tap repair', 500, 500]);
    await HomeService.updateOne({ _id: svc.fixed.id }, { 'pricing.amount': 500, title: 'Tap repair' });
  });

  test('booking from the cart empties it', async () => {
    ok(await api('PUT', '/home-services/cart/items', { token: t.c3, body: { service_id: svc.hourly.id, qty: 2 } }));
    const b = ok(await book(t.c3, { items: undefined, date: freshDay() }), 201).data;
    assert.equal(b.totals.total, 600);
    assert.deepEqual(ok(await api('GET', '/home-services/cart', { token: t.c3 })).data.items, []);
  });
});

describe('capacity', () => {
  test('a full slot is refused, and rejecting or cancelling frees it', async () => {
    const date = freshDay();
    const first = ok(await book(t.c1, { date }), 201).data;
    assert.equal((await book(t.c2, { date })).status, 409);
    assert.equal(await slotCount(date), 1);
    const open = ok(await api('GET', `/home-services/businesses/${u.business.slug}/slots?date=${date}`)).data.slots;
    assert.equal(open.find((s) => s.start === '09:00').available, false);
    assert.equal(open.find((s) => s.start === '11:00').available, true);

    ok(await act(first.id, 'reject', t.pro, { reason: 'Fully booked that day' }));
    assert.equal(await slotCount(date), 0);
    const second = ok(await book(t.c2, { date }), 201).data;
    ok(await act(second.id, 'cancel', t.c2, { reason: 'Plans changed' }));
    assert.equal(await slotCount(date), 0);
    ok(await book(t.c3, { date }), 201);
  });

  test('at most the places available are taken, however many ask at once', async () => {
    const date = freshDay();
    const tokens = [t.c1, t.c2, t.c3, t.c4, t.c5];
    const results = await Promise.all(tokens.map((token) => book(token, { date, slot_start: '13:00' })));
    assert.equal(results.filter((r) => r.status === 201).length, 1, results.map((r) => r.status).join());
    assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 409));
    assert.equal(await slotCount(date, '13:00'), 1);
    assert.equal(await ServiceBooking.countDocuments({ 'schedule.date': date, 'schedule.slotStart': '13:00' }), 1);

    ok(await api('PUT', '/home-services/me/availability', { token: t.pro, body: { max_per_slot: 2 } }));
    const date2 = freshDay();
    const again = await Promise.all(tokens.map((token) => book(token, { date: date2, slot_start: '15:00' })));
    assert.equal(again.filter((r) => r.status === 201).length, 2);
    ok(await api('PUT', '/home-services/me/availability', { token: t.pro, body: { max_per_slot: 1 } }));
  });
});

describe('a booking through its life', () => {
  let b;
  test('the provider sees it with the customer\'s details; strangers do not see it at all', async () => {
    b = await fresh(t.c1, { notes: 'Gate code 1234' });
    const received = ok(await api('GET', '/service-bookings/received?status=pending', { token: t.pro }));
    const mine = received.data.find((x) => x.id === b.id);
    assert.equal(mine.customer.phone, '9812345678');
    assert.equal(mine.notes, 'Gate code 1234');
    assert.ok(received.counts.pending >= 1);

    assert.equal((await get(b.id, t.c2)).status, 404);
    assert.equal((await get(b.id, t.other)).status, 404);
    assert.equal((await get(b.id, t.outsider)).status, 404, 'staff not in charge of this provider');
    assert.equal((await get('nope', t.c1)).status, 404);
    assert.equal((await get(b.id)).status, 401);
    ok(await get(b.id, t.c1));
    ok(await get(b.id, t.pro));
    ok(await get(b.id, t.staff));
    assert.equal((await api('GET', '/service-bookings/received', { token: t.c1 })).status, 403);
    assert.ok(ok(await api('GET', '/service-bookings/mine', { token: t.c1 })).data.some((x) => x.id === b.id));
    assert.ok(!ok(await api('GET', '/service-bookings/mine', { token: t.c2 })).data.some((x) => x.id === b.id));
  });

  test('only the right person can take each step, in the right order', async () => {
    assert.equal((await act(b.id, 'accept', t.c1)).status, 403, 'the customer cannot accept');
    assert.equal((await act(b.id, 'accept', t.c2)).status, 404);
    assert.equal((await act(b.id, 'accept', t.outsider)).status, 404);
    assert.equal((await act(b.id, 'complete', t.pro)).status, 409, 'not started');
    assert.equal((await act(b.id, 'start', t.pro)).status, 409, 'not accepted');
    assert.equal((await act(b.id, 'assign', t.pro, { technician: { name: 'Ravi' } })).status, 409);
    assert.equal((await act(b.id, 'reject', t.pro)).status, 422, 'a reason is needed');
    assert.equal((await act(b.id, 'fly', t.pro)).status, 404);

    const accepted = ok(await act(b.id, 'accept', t.pro)).data;
    assert.equal(accepted.status, 'accepted');
    assert.equal((await act(b.id, 'accept', t.pro)).status, 409);
    assert.equal((await act(b.id, 'reject', t.pro, { reason: 'Changed my mind' })).status, 409, 'too late to reject');
    assert.ok(await Notification.exists({ user: u.c1._id, title: 'Booking accepted' }));
    // now the customer may reach the provider
    assert.equal(ok(await get(b.id, t.c1)).data.provider.phone, '9000011111');

    assert.equal((await act(b.id, 'assign', t.pro, {})).status, 422, 'a technician is needed');
    assert.equal((await act(b.id, 'assign', t.pro, { technician: { name: 'Ravi', phone: 'nope' } })).status, 422);
    const assigned = ok(await act(b.id, 'assign', t.pro, { technician: { name: 'Ravi', phone: '9444400000' } })).data;
    assert.deepEqual(assigned.technician, { name: 'Ravi', phone: '9444400000' });
    assert.equal(ok(await act(b.id, 'assign', t.pro, { technician: { name: 'Suresh' } })).data.technician.name, 'Suresh', 'reassignment');
    ok(await act(b.id, 'start', t.pro));
    assert.equal((await act(b.id, 'cancel', t.c1, { reason: 'Never mind' })).status, 409, 'the work has started');
    assert.equal((await act(b.id, 'cancel', t.pro, { reason: 'Never mind' })).status, 409);
    ok(await act(b.id, 'complete', t.pro));
    assert.equal((await act(b.id, 'complete', t.pro)).status, 409);
    assert.equal((await act(b.id, 'cancel', t.c1, { reason: 'Too late' })).status, 409);

    const final = ok(await get(b.id, t.c1)).data;
    assert.equal(final.status, 'completed');
    assert.deepEqual(final.history.map((x) => x.to), ['pending', 'accepted', 'assigned', 'assigned', 'in_progress', 'completed']);
    assert.equal((await HomeServiceBusiness.findById(u.business._id)).completedCount, 1);
  });

  test('two people acting at once apply the step once', async () => {
    const x = await fresh(t.c2);
    const results = await Promise.all([act(x.id, 'accept', t.pro), act(x.id, 'accept', t.staff), act(x.id, 'reject', t.pro, { reason: 'Both at once' })]);
    assert.equal(results.filter((r) => r.status === 200).length, 1, results.map((r) => r.status).join());
    assert.ok(results.filter((r) => r.status !== 200).every((r) => r.status === 409));
    assert.equal((await ServiceBooking.findById(x.id)).statusHistory.length, 2);
  });

  test('cancelling needs a reason; the customer cancels before the work starts; staff can stop a started job', async () => {
    const x = await fresh(t.c2);
    assert.equal((await act(x.id, 'cancel', t.c2)).status, 422);
    ok(await act(x.id, 'accept', t.pro));
    const cancelled = ok(await act(x.id, 'cancel', t.c2, { reason: 'Plans changed' })).data;
    assert.deepEqual([cancelled.status, cancelled.cancellation.by, cancelled.cancellation.reason], ['cancelled', 'customer', 'Plans changed']);
    assert.ok(await Notification.exists({ user: u.pro._id, title: 'Booking cancelled' }));

    const y = await fresh(t.c2);
    ok(await act(y.id, 'accept', t.pro));
    ok(await act(y.id, 'start', t.pro));
    ok(await act(y.id, 'cancel', t.staff, { reason: 'Provider unreachable' }));
    assert.ok(await AuditLog.exists({ targetUser: u.pro._id, action: 'service_booking_cancel' }));
    assert.equal((await act(y.id, 'cancel', t.outsider, { reason: 'x y z' })).status, 404);
  });

  test('staff manage bookings only of their providers', async () => {
    assert.ok(ok(await api('GET', '/service-bookings/admin', { token: t.staff })).total > 0);
    assert.ok(ok(await api('GET', '/service-bookings/admin?status=completed', { token: t.admin })).data.every((x) => x.status === 'completed'));
    assert.equal((await api('GET', '/service-bookings/admin', { token: t.outsider })).status, 403);
    assert.equal((await api('GET', '/service-bookings/admin', { token: t.c1 })).status, 403);
    assert.equal((await api('GET', '/service-bookings/admin?q=HB-', { token: t.staff })).status, 200);
  });
});

describe('payments', () => {
  let b;
  const pay = (id, body, token = t.pro) => api('POST', `/service-bookings/${id}/payments`, { token, body });
  test('a ledger that cannot overpay, and a status that follows it', async () => {
    b = await fresh(t.c1, { items: [{ service_id: svc.fixed.id }, { service_id: svc.hourly.id, qty: 2 }] }); // 1100
    assert.equal((await pay(b.id, { amount: 100, method: 'cash' })).status, 409, 'not accepted yet');
    ok(await act(b.id, 'accept', t.pro));
    assert.equal((await pay(b.id, { amount: 100, method: 'cash' }, t.c1)).status, 403, 'the customer cannot record payments');
    assert.equal((await pay(b.id, { amount: 100, method: 'cash' }, t.c2)).status, 404);
    assert.equal((await pay(b.id, { amount: 0, method: 'cash' })).status, 422);
    assert.equal((await pay(b.id, { amount: 10.123, method: 'cash' })).status, 422);
    assert.equal((await pay(b.id, { amount: 100, method: 'bitcoin' })).status, 422);
    assert.equal((await pay(b.id, { amount: 1200, method: 'cash' })).status, 422, 'more than the price');

    const part = ok(await pay(b.id, { amount: 400, method: 'upi', reference: 'UPI123' }), 201);
    assert.equal(part.summary.status, 'partial');
    ok(await pay(b.id, { amount: 700, method: 'cash' }), 201);
    assert.equal((await ServiceBooking.findById(b.id)).paymentStatus, 'paid');
    assert.equal((await pay(b.id, { amount: 1, method: 'cash' })).status, 422, 'already paid in full');
    assert.equal(await ServicePayment.countDocuments({ booking: b.id }), 2);
  });

  test('simultaneous payments cannot together exceed the price', async () => {
    const x = await fresh(t.c2);
    ok(await act(x.id, 'accept', t.pro));
    const results = await Promise.all([1, 2, 3].map(() => pay(x.id, { amount: 300, method: 'cash' })));
    assert.equal(results.filter((r) => r.status === 201).length, 1, results.map((r) => r.status).join()); // 500 owed: one 300 fits, a second does not
    assert.equal((await ServiceBooking.findById(x.id)).ledger.charged, 300);
    assert.equal(await ServicePayment.countDocuments({ booking: x.id }), 1);
  });

  test('both sides can read the ledger, nobody else; only staff refund', async () => {
    const asCustomer = ok(await api('GET', `/service-bookings/${b.id}/payments`, { token: t.c1 }));
    assert.equal(asCustomer.data.length, 2);
    assert.deepEqual(asCustomer.summary, { total: 1100, paid: 1100, refunded: 0, status: 'paid' });
    ok(await api('GET', `/service-bookings/${b.id}/payments`, { token: t.pro }));
    assert.equal((await api('GET', `/service-bookings/${b.id}/payments`, { token: t.c2 })).status, 404);

    const refund = (body, token = t.staff) => api('POST', `/service-bookings/${b.id}/refund`, { token, body });
    assert.equal((await refund({ amount: 100, method: 'upi', reason: 'Goodwill' }, t.pro)).status, 403);
    assert.equal((await refund({ amount: 100, method: 'upi', reason: 'Goodwill' }, t.c1)).status, 403);
    assert.equal((await refund({ amount: 100, method: 'upi', reason: 'Goodwill' }, t.outsider)).status, 404);
    assert.equal((await refund({ amount: 100, method: 'upi' })).status, 422, 'a reason is needed');
    assert.equal((await refund({ amount: 1101, method: 'upi', reason: 'Too much' })).status, 422);
    assert.equal(ok(await refund({ amount: 100, method: 'upi', reason: 'Goodwill' }), 201).summary.status, 'partially_refunded');
    assert.equal(ok(await refund({ amount: 1000, method: 'bank', reason: 'Job not done' }, t.admin), 201).summary.status, 'refunded');
    assert.equal((await refund({ amount: 1, method: 'bank', reason: 'More' })).status, 422, 'nothing left to refund');
    assert.ok(await AuditLog.exists({ targetUser: u.pro._id, action: 'service_booking_refund' }));
    assert.ok(await Notification.exists({ user: u.c1._id, title: 'Refund recorded' }));
    assert.equal(ok(await get(b.id, t.c1)).data.payment.refunded, 1100);
  });
});

describe('disputes', () => {
  let done;
  test('only the customer, only after the job, once; staff resolve', async () => {
    done = await fresh(t.c4);
    const dispute = (id, token, reason = 'The tap still leaks after the visit') => api('POST', `/service-bookings/${id}/dispute`, { token, body: { reason } });
    ok(await act(done.id, 'accept', t.pro));
    assert.equal((await dispute(done.id, t.c4)).status, 409, 'not finished yet');
    ok(await act(done.id, 'start', t.pro));
    ok(await act(done.id, 'complete', t.pro));
    assert.equal((await dispute(done.id, t.pro)).status, 403);
    assert.equal((await dispute(done.id, t.c5)).status, 404);
    assert.equal((await dispute(done.id, t.c4, 'bad')).status, 422);
    const opened = ok(await dispute(done.id, t.c4)).data;
    assert.equal(opened.dispute.status, 'open');
    assert.equal((await dispute(done.id, t.c4)).status, 409);
    assert.ok(await Notification.exists({ user: u.pro._id, title: 'A customer raised a dispute' }));
    assert.ok(ok(await api('GET', '/service-bookings/admin?dispute=open', { token: t.staff })).data.some((x) => x.id === done.id));

    const resolve = (token, resolution = 'Provider will revisit and fix the tap') => api('POST', `/service-bookings/${done.id}/resolve-dispute`, { token, body: { resolution } });
    assert.equal((await resolve(t.pro)).status, 403);
    assert.equal((await resolve(t.c4)).status, 403);
    assert.equal((await resolve(t.staff, 'no')).status, 422);
    assert.equal(ok(await resolve(t.staff)).data.dispute.status, 'resolved');
    assert.equal((await resolve(t.staff)).status, 409);
    assert.ok(await AuditLog.exists({ targetUser: u.pro._id, action: 'service_booking_dispute_resolved' }));
  });

  test('the dispute window is seven days', async () => {
    const old = await fresh(t.c5);
    ok(await act(old.id, 'cancel', t.c5, { reason: 'Changed plans' }));
    await ServiceBooking.updateOne({ _id: old.id }, { $set: { 'statusHistory.1.at': new Date(Date.now() - 8 * 86400000) } });
    assert.equal((await api('POST', `/service-bookings/${old.id}/dispute`, { token: t.c5, body: { reason: 'I was still charged a fee' } })).status, 409);
  });
});

describe('reviews', () => {
  const review = (id, token, body) => api('POST', `/service-bookings/${id}/review`, { token, body });
  let done; let reviewId;
  test('a customer reviews a completed booking once; the rating follows', async () => {
    done = await fresh(t.c4);
    ok(await act(done.id, 'accept', t.pro));
    assert.equal((await review(done.id, t.c4, { rating: 5 })).status, 409, 'not completed');
    ok(await act(done.id, 'start', t.pro));
    ok(await act(done.id, 'complete', t.pro));
    assert.equal((await review(done.id, t.c4, { rating: 0 })).status, 422);
    assert.equal((await review(done.id, t.c4, { rating: 6 })).status, 422);
    assert.equal((await review(done.id, t.c4, { rating: 4.5 })).status, 422);
    assert.equal((await review(done.id, t.pro, { rating: 5 })).status, 403, 'the provider cannot review themselves');
    assert.equal((await review(done.id, t.c5, { rating: 5 })).status, 404);
    const r = ok(await review(done.id, t.c4, { rating: 4, title: 'Prompt and neat', comment: 'Fixed it in 30 minutes.' }), 201).data;
    reviewId = r.id;
    assert.equal((await review(done.id, t.c4, { rating: 5 })).status, 409);
    assert.equal(ok(await get(done.id, t.c4)).data.reviewed, true);

    const page = ok(await api('GET', `/home-services/businesses/${u.business.slug}`)).data;
    assert.equal(page.reviews.count, 1);
    assert.equal(page.reviews.average, 4);
    assert.equal(page.rating.avg, 4);
    const raw = JSON.stringify(page.reviews);
    for (const secret of [String(u.c4._id), u.c4.email, u.c4.phone]) assert.ok(!raw.includes(secret), `leaked ${secret}`);
    assert.match(page.reviews.items[0].reviewer, /^Test .\.$/, 'a first name and an initial at most');
  });

  test('the public list, the provider\'s reply, the author\'s edit', async () => {
    const list = ok(await api('GET', `/service-reviews?business=${u.business.slug}`));
    assert.equal(list.total, 1);
    assert.deepEqual(list.summary, { average: 4, count: 1 });
    assert.equal((await api('GET', '/service-reviews')).status, 422);
    assert.equal((await api('GET', '/service-reviews?business=nobody')).status, 404);

    const reply = (token, text = 'Thank you, happy to help!') => api('POST', `/service-reviews/${reviewId}/reply`, { token, body: { text } });
    assert.equal((await reply(t.c4)).status, 404);
    assert.equal((await reply(t.other)).status, 404);
    assert.equal((await reply()).status, 401);
    assert.equal(ok(await reply(t.pro)).data.reply.text, 'Thank you, happy to help!');
    assert.equal(ok(await api('GET', `/service-reviews?business=${u.business.slug}`)).data[0].reply.text, 'Thank you, happy to help!');

    const edit = (token, body) => api('PUT', `/service-reviews/${reviewId}`, { token, body });
    assert.equal((await edit(t.c5, { rating: 1 })).status, 404);
    assert.equal((await edit(t.pro, { rating: 1 })).status, 404);
    ok(await edit(t.c4, { rating: 5, comment: 'Even better on reflection' }));
    assert.equal((await HomeServiceBusiness.findById(u.business._id)).rating.avg, 5);
    await ServiceReview.collection.updateOne({ _id: new ObjectId(reviewId) }, { $set: { createdAt: new Date(Date.now() - 8 * 86400000) } });
    assert.equal((await edit(t.c4, { rating: 1 })).status, 409, 'after the edit window');
  });

  test('staff can hide a review, and the rating is recomputed', async () => {
    const hide = (token, body = { reason: 'Contains personal details' }) => api('POST', `/service-reviews/${reviewId}/hide`, { token, body });
    assert.equal((await hide(t.c4)).status, 404);
    assert.equal((await hide(t.pro)).status, 404);
    assert.equal((await hide(t.outsider)).status, 403);
    assert.equal((await hide(t.staff, {})).status, 422);
    ok(await hide(t.staff));
    assert.equal((await hide(t.staff)).status, 409);
    const page = ok(await api('GET', `/home-services/businesses/${u.business.slug}`)).data;
    assert.deepEqual([page.reviews.count, page.reviews.average, page.rating], [0, null, null]);
    assert.equal(ok(await api('GET', `/service-reviews?business=${u.business.slug}`)).total, 0);
    assert.equal((await api('POST', `/service-reviews/${reviewId}/reply`, { token: t.pro, body: { text: 'Reply to hidden' } })).status, 409);
    ok(await api('POST', `/service-reviews/${reviewId}/unhide`, { token: t.admin, body: { reason: 'Edited text is fine' } }));
    assert.equal(ok(await api('GET', `/home-services/businesses/${u.business.slug}`)).data.reviews.count, 1);
    assert.ok(await AuditLog.exists({ targetUser: u.pro._id, action: 'service_review_hide' }));
  });
});

describe('professional reviews', () => {
  test('only after an enquiry has led to work, once', async () => {
    u.arch = await h.makeUser('service');
    await ServiceProviderProfile.create({ user: u.arch._id, category: 'architect', legalEntityName: 'Arch Studio', lifecycleStatus: 'active', identityStatus: 'verified', qualificationStatus: 'verified' });
    t.arch = await h.login(u.arch);
    ok(await api('PUT', '/professional-services/me/profile', { token: t.arch, body: {
      display_name: 'Asha Rao', designation: 'Architect', headline: 'Homes that fit', about: 'Twenty years of residential architecture across the city and beyond, from flats to villas.',
      category_keys: ['architect'], service_locations: [{ city: 'Chennai' }] } }));
    ok(await api('POST', '/professional-services/me/publish', { token: t.arch }));
    const slug = (await ProfessionalProfile.findOne({ user: u.arch._id })).slug;
    const rate = (token, body = { rating: 5, comment: 'Wonderful to work with' }) => api('POST', `/professional-services/${slug}/reviews`, { token, body });

    assert.equal((await rate()).status, 401);
    assert.equal((await rate(t.c1)).status, 409, 'never enquired');
    ok(await api('POST', '/service-enquiries', { token: t.c1, body: { professional: slug, name: 'Meera K', phone: '9812345678', consent: true, message: 'Need a plan' } }), 201);
    assert.equal((await rate(t.c1)).status, 409, 'enquiry has not led to work');
    await Lead.updateOne({ sender: u.c1._id, professional: { $ne: null } }, { status: 'booked' });
    assert.equal((await rate(t.arch)).status, 422);
    assert.equal((await rate(t.c1, { rating: 9 })).status, 422);
    ok(await rate(t.c1), 201);
    assert.equal((await rate(t.c1)).status, 409, 'once');
    assert.equal((await rate(t.c2)).status, 409, 'someone else has not enquired');

    const page = ok(await api('GET', `/professional-services/${slug}`)).data;
    assert.equal(page.reviews.count, 1);
    assert.equal(page.reviews.items[0].comment, 'Wonderful to work with');
    assert.equal(ok(await api('GET', `/service-reviews?professional=${slug}`)).total, 1);
    assert.equal(ok(await api('GET', '/professional-services?q=Asha')).data[0].rating.count, 1);
  });
});

describe('unanswered bookings', () => {
  test('close after a day, free the slot and tell the customer', async () => {
    const date = freshDay();
    const stale = ok(await book(t.c1, { date }), 201).data;
    const recent = await fresh(t.c2);
    const accepted = await fresh(t.c3);
    ok(await act(accepted.id, 'accept', t.pro));
    // createdAt is immutable in Mongoose, so age them in the collection itself
    await ServiceBooking.collection.updateMany({ _id: { $in: [new ObjectId(stale.id), new ObjectId(accepted.id)] } }, { $set: { createdAt: new Date(Date.now() - 25 * 3600 * 1000) } });
    assert.ok(await bookingLib.expireStale() >= 1);

    const closed = await ServiceBooking.findById(stale.id);
    assert.equal(closed.status, 'cancelled');
    assert.equal(closed.cancellation.by, 'system');
    assert.equal(await slotCount(date), 0);
    assert.ok(await Notification.exists({ user: u.c1._id, title: 'Booking cancelled', body: /did not respond/ }));
    assert.equal((await ServiceBooking.findById(recent.id)).status, 'pending', 'a recent one waits');
    assert.equal((await ServiceBooking.findById(accepted.id)).status, 'accepted', 'an accepted one is not touched');
    assert.equal(await bookingLib.expireStale(), 0);
  });
});

describe('reports', () => {
  test('the numbers add up, and only the right staff see them', async () => {
    const s = ok(await api('GET', '/admin/services/reports/summary', { token: t.admin })).data;
    assert.equal(s.home.bookings.total, await ServiceBooking.countDocuments());
    assert.equal(s.home.bookings.completed, await ServiceBooking.countDocuments({ status: 'completed' }));
    assert.equal(s.home.bookings.cancelled, await ServiceBooking.countDocuments({ status: 'cancelled' }));
    assert.equal(Object.values(s.home.bookings.by_status).reduce((a, b) => a + b, 0), s.home.bookings.total);
    assert.equal(s.home.open_disputes, await ServiceBooking.countDocuments({ 'dispute.status': 'open' }));
    assert.equal(s.professional.enquiries, await Lead.countDocuments({ professional: { $ne: null } }));
    assert.ok(s.providers.total >= 2 && s.providers.verified.home >= 1 && s.providers.verified.professional >= 1);
    assert.equal(s.revenue.collected, 1100 + 300);
    assert.equal(s.revenue.refunded, 1100);
    assert.equal(s.revenue.net, 300);
    assert.equal(ok(await api('GET', '/admin/services/reports/summary', { token: t.staff })).data.revenue.net, 300);

    assert.equal((await api('GET', '/admin/services/reports/summary', { token: t.outsider })).status, 403);
    assert.equal((await api('GET', '/admin/services/reports/summary', { token: t.c1 })).status, 403);
    assert.equal((await api('GET', '/admin/services/reports/summary')).status, 401);

    const days = ok(await api('GET', '/admin/services/reports/revenue', { token: t.admin })).data;
    assert.equal(days.reduce((n, d) => n + d.net, 0), 300);
    assert.equal((await api('GET', '/admin/services/reports/revenue?from=2027-01-02&to=2027-01-01', { token: t.admin })).status, 422);
  });
});
