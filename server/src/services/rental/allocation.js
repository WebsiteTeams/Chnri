// Who holds which bed. Every change starts with one conditional update on the
// bed, so two requests can never both get it; unique indexes on open bookings
// and active stays back that up. If a later write fails, the claim is undone.
const { Types } = require('mongoose');
const { Bed, Room, Floor, RentalProperty } = require('../../models/rental');
const { RentalTenant, RentalLead, RentalVisit, Booking, Stay } = require('../../models/rentalTenancy');
const { HttpError } = require('../../utils/helpers');

/** The calendar day in India, as the UTC midnight that dates are stored as. */
const today = () => new Date(`${new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00Z`);
const day = (value) => new Date(`${value}T00:00:00Z`);

const claimable = (moveIn, { advance }) => {
  const free = { status: 'available', booking: null, $or: [{ availableFrom: null }, { availableFrom: { $lte: moveIn } }] };
  if (!advance) return free;
  // an occupied bed can be booked ahead once its tenant has given notice
  return { $or: [free, { status: 'occupied', booking: null, vacatingOn: { $ne: null, $lte: moveIn } }] };
};

/** The bed with its room and property, if new people may be placed in it. */
async function placeFor(ctx, bedId) {
  const bed = await Bed.findOne({ _id: bedId, organization: ctx.organization._id }).lean();
  if (!bed || !ctx.mayReach(bed.property)) throw new HttpError(404, 'Bed not found');
  const [room, property] = await Promise.all([Room.findById(bed.room).lean(), RentalProperty.findById(bed.property).lean()]);
  if (!property || property.archivedAt || property.status !== 'active') throw new HttpError(409, 'That property is not active');
  if (!room || room.status !== 'active') throw new HttpError(409, 'That room is not active');
  const floor = await Floor.findById(room.floor).select('status name').lean();
  if (floor?.status === 'inactive') throw new HttpError(409, 'That floor is not active');
  return { bed, room, property, label: `${property.name} · Room ${room.number} · Bed ${bed.number}` };
}

const unavailable = (bed, moveIn) => {
  if (bed?.booking) return 'That bed is already booked';
  if (bed?.status === 'occupied') return 'That bed is occupied and not due to be free by then';
  if (bed?.status === 'available' && bed.availableFrom > moveIn) return `That bed is available from ${bed.availableFrom.toISOString().slice(0, 10)}`;
  return `That bed is ${bed ? bed.status.replace('maintenance', 'under maintenance') : 'gone'}`;
};

async function claim(bedId, moveIn, options, update) {
  const claimed = await Bed.findOneAndUpdate({ _id: bedId, ...claimable(moveIn, options) }, update, { new: true });
  if (!claimed) throw new HttpError(409, unavailable(await Bed.findById(bedId).lean(), moveIn));
  return claimed;
}

/** A booking or move-out leaves a bed free unless someone else still holds it. */
const releaseBooking = (bedId, bookingId) => Bed.updateOne({ _id: bedId, booking: bookingId }, [
  { $set: { status: { $cond: [{ $eq: ['$status', 'reserved'] }, 'available', '$status'] }, booking: null } },
]);
const releaseStay = (bedId, stayId) => Bed.updateOne({ _id: bedId, stay: stayId }, [
  { $set: { status: { $cond: [{ $ifNull: ['$booking', false] }, 'reserved', 'available'] }, stay: null, vacatingOn: null } },
]);
const occupy = (stayId) => ({ $set: { status: 'occupied', stay: stayId, statusNote: '' }, $unset: { availableFrom: 1, vacatingOn: 1 } });

/** A tenant's status and the properties they belong to, from what they hold now. */
async function refreshTenant(tenantId) {
  const [stay, booking, last] = await Promise.all([
    Stay.findOne({ tenant: tenantId, status: 'active' }).select('property').lean(),
    Booking.findOne({ tenant: tenantId, status: 'confirmed' }).select('property').lean(),
    Stay.findOne({ tenant: tenantId, status: 'ended' }).sort({ endDate: -1, createdAt: -1 }).select('property').lean(),
  ]);
  const status = stay ? 'active' : booking ? 'booked' : last ? 'moved_out' : 'prospective';
  const held = [stay?.property, booking?.property].filter(Boolean);
  const properties = held.length ? held : last ? [last.property] : null;
  await RentalTenant.updateOne({ _id: tenantId }, { status, ...(properties ? { properties: [...new Set(properties.map(String))] } : {}) });
}

const clash = (e) => {
  if (e.code !== 11000) throw e;
  const message = String(e.message);
  if (message.includes('one_open_booking_per_tenant')) throw new HttpError(409, 'This tenant already has an open booking');
  if (message.includes('one_bed_per_tenant')) throw new HttpError(409, 'This tenant is already staying in a bed. Transfer or move them out first.');
  throw new HttpError(409, 'That bed was just taken. Choose another.');
};

/** A booked or lost enquiry has no visit left to make. */
const closeVisits = (leadId, outcome) => RentalVisit.updateMany({ lead: leadId, status: 'scheduled' }, { status: 'cancelled', outcome });

async function leadBooked(leadId, tenantId, actor, note) {
  if (!leadId) return;
  await RentalLead.updateOne(
    { _id: leadId }, { $set: { stage: 'booked', tenant: tenantId }, $unset: { openKey: 1, followUpAt: 1, lostReason: 1 }, $push: { timeline: { text: note, actor } } },
  );
  await closeVisits(leadId, 'Closed when the enquiry was booked');
}

async function book(ctx, tenant, data) {
  const moveIn = day(data.move_in_date);
  if (moveIn < today()) throw new HttpError(422, 'The move-in date cannot be in the past');
  const place = await placeFor(ctx, data.bed_id);
  if (await Stay.exists({ tenant: tenant._id, status: 'active', bed: place.bed._id })) throw new HttpError(409, 'This tenant is already in that bed');
  const id = new Types.ObjectId();
  await claim(place.bed._id, moveIn, { advance: true }, [
    { $set: { booking: id, status: { $cond: [{ $eq: ['$status', 'available'] }, 'reserved', '$status'] } } },
  ]);
  let booking;
  try {
    booking = await Booking.create({
      _id: id, organization: ctx.organization._id, property: place.property._id, room: place.room._id, bed: place.bed._id,
      tenant: tenant._id, lead: data.lead || tenant.lead, moveInDate: moveIn,
      rent: data.rent ?? place.bed.rent ?? place.room.rent, deposit: data.deposit ?? place.bed.deposit ?? place.room.deposit,
      tokenAmount: data.token_amount, tokenNote: data.token_note, createdBy: ctx.user._id,
    });
  } catch (e) {
    await releaseBooking(place.bed._id, id);
    clash(e);
  }
  await refreshTenant(tenant._id);
  await leadBooked(booking.lead, tenant._id, ctx.user._id, `Booked ${place.label} from ${data.move_in_date}`);
  return { booking, place };
}

async function cancelBooking(ctx, booking, reason) {
  const cancelled = await Booking.findOneAndUpdate({ _id: booking._id, status: 'confirmed' }, { status: 'cancelled', cancelReason: reason }, { new: true });
  if (!cancelled) throw new HttpError(409, 'This booking is no longer open');
  await releaseBooking(cancelled.bed, cancelled._id);
  await refreshTenant(cancelled.tenant);
  if (cancelled.lead) {
    await RentalLead.updateOne({ _id: cancelled.lead, stage: 'booked' },
      { $set: { stage: 'interested' }, $push: { timeline: { text: `Booking cancelled: ${reason}`.slice(0, 300), actor: ctx.user._id } } });
  }
  return cancelled;
}

const stayDoc = (ctx, place, tenantId, fields) => ({
  organization: ctx.organization._id, property: place.property._id, room: place.room._id, bed: place.bed._id,
  tenant: tenantId, label: place.label, createdBy: ctx.user._id, ...fields,
});

/** How far back an existing tenant's move-in may be recorded. */
const MAX_YEARS_BACK = 10;

const startDay = (value) => {
  const start = value ? day(value) : today();
  const earliest = today();
  earliest.setUTCFullYear(earliest.getUTCFullYear() - MAX_YEARS_BACK);
  if (start < earliest) throw new HttpError(422, `The move-in date cannot be more than ${MAX_YEARS_BACK} years ago`);
  if (start > today()) throw new HttpError(422, 'A move-in cannot be dated in the future. Make a booking instead.');
  return start;
};

/** Move in against a booking. */
async function checkIn(ctx, booking, data) {
  if (booking.status !== 'confirmed') throw new HttpError(409, 'This booking is no longer open');
  const start = startDay(data.date);
  const place = await placeFor(ctx, booking.bed);
  const id = new Types.ObjectId();
  const claimed = await Bed.findOneAndUpdate(
    { _id: place.bed._id, booking: booking._id, stay: null, status: 'reserved' },
    { ...occupy(id), $set: { ...occupy(id).$set, booking: null } },
  );
  if (!claimed) throw new HttpError(409, 'The bed is not free yet. Record the current tenant’s move-out first.');
  let stay;
  try {
    stay = await Stay.create(stayDoc(ctx, place, booking.tenant, {
      _id: id, booking: booking._id, startDate: start, rent: booking.rent, deposit: booking.deposit, agreement: data.agreement,
    }));
  } catch (e) {
    await Bed.updateOne({ _id: place.bed._id, stay: id }, { $set: { status: 'reserved', stay: null, booking: booking._id } });
    clash(e);
  }
  await Booking.updateOne({ _id: booking._id }, { status: 'checked_in' });
  await refreshTenant(booking.tenant);
  return { stay, place };
}

/** Move in without a booking. */
async function moveIn(ctx, tenant, data) {
  const start = startDay(data.date);
  if (await Booking.exists({ tenant: tenant._id, status: 'confirmed' })) throw new HttpError(409, 'This tenant has an open booking. Move in from the booking, or cancel it first.');
  const place = await placeFor(ctx, data.bed_id);
  const id = new Types.ObjectId();
  // judged against today: a bed held back until a later date is not free now
  await claim(place.bed._id, today(), { advance: false }, occupy(id));
  let stay;
  try {
    stay = await Stay.create(stayDoc(ctx, place, tenant._id, {
      _id: id, startDate: start, agreement: data.agreement,
      rent: data.rent ?? place.bed.rent ?? place.room.rent, deposit: data.deposit ?? place.bed.deposit ?? place.room.deposit,
    }));
  } catch (e) {
    await releaseStay(place.bed._id, id);
    clash(e);
  }
  await refreshTenant(tenant._id);
  await leadBooked(tenant.lead, tenant._id, ctx.user._id, `Moved in to ${place.label}`);
  return { stay, place };
}

const active = (stay) => { if (stay.status !== 'active') throw new HttpError(409, 'This stay has already ended'); };

async function giveNotice(stay, date) {
  active(stay);
  const leaving = day(date);
  if (leaving < today()) throw new HttpError(422, 'The expected move-out cannot be in the past');
  const booked = await Booking.findOne({ bed: stay.bed, status: 'confirmed' }).select('moveInDate').lean();
  if (booked && leaving > booked.moveInDate) throw new HttpError(409, `The bed is booked from ${booked.moveInDate.toISOString().slice(0, 10)}. Choose that day or earlier.`);
  const saved = await Stay.findOneAndUpdate({ _id: stay._id, status: 'active' }, { noticeGivenOn: today(), expectedMoveOut: leaving }, { new: true });
  if (!saved) throw new HttpError(409, 'This stay has already ended');
  await Bed.updateOne({ _id: stay.bed, stay: stay._id }, { vacatingOn: leaving });
  return saved;
}

async function withdrawNotice(stay) {
  active(stay);
  // refused while someone is booked into the bed on the strength of this notice
  const freed = await Bed.updateOne({ _id: stay.bed, stay: stay._id, booking: null }, { vacatingOn: null });
  if (!freed.matchedCount) throw new HttpError(409, 'Someone is booked into this bed. Cancel that booking first.');
  return Stay.findOneAndUpdate({ _id: stay._id }, { $unset: { noticeGivenOn: 1, expectedMoveOut: 1 } }, { new: true });
}

const endDay = (stay, value) => {
  const end = value ? day(value) : today();
  if (end > today()) throw new HttpError(422, 'A move-out cannot be dated in the future. Record notice instead.');
  if (end < stay.startDate) throw new HttpError(422, 'The date is before this stay began');
  return end;
};

async function moveOut(stay, data) {
  active(stay);
  const ended = await Stay.findOneAndUpdate(
    { _id: stay._id, status: 'active' }, { status: 'ended', endReason: 'moved_out', endDate: endDay(stay, data.date), endNote: data.note }, { new: true },
  );
  if (!ended) throw new HttpError(409, 'This stay has already ended');
  await releaseStay(ended.bed, ended._id);
  await refreshTenant(ended.tenant);
  return ended;
}

/** Another bed for the same tenant, keeping both periods in the history. */
async function transfer(ctx, stay, data) {
  active(stay);
  const date = endDay(stay, data.date);
  const place = await placeFor(ctx, data.bed_id);
  if (String(place.bed._id) === String(stay.bed)) throw new HttpError(422, 'Choose a different bed');
  if (await Booking.exists({ tenant: stay.tenant, status: 'confirmed' })) throw new HttpError(409, 'This tenant has an open booking. Cancel it before transferring.');
  const id = new Types.ObjectId();
  await claim(place.bed._id, today(), { advance: false }, occupy(id));
  const ended = await Stay.findOneAndUpdate({ _id: stay._id, status: 'active' }, { status: 'ended', endReason: 'transferred', endDate: date, endNote: data.note }, { new: true });
  if (!ended) {
    await releaseStay(place.bed._id, id);
    throw new HttpError(409, 'This stay has already ended');
  }
  let next;
  try {
    next = await Stay.create(stayDoc(ctx, place, stay.tenant, {
      _id: id, startDate: date, transferredFrom: stay._id, agreement: stay.agreement,
      // notice is about the tenant leaving, so it moves with them
      noticeGivenOn: stay.noticeGivenOn, expectedMoveOut: stay.expectedMoveOut,
      rent: data.rent ?? place.bed.rent ?? place.room.rent, deposit: data.deposit ?? stay.deposit,
    }));
  } catch (e) {
    await Stay.updateOne({ _id: stay._id }, { $set: { status: 'active' }, $unset: { endReason: 1, endDate: 1, endNote: 1 } });
    await releaseStay(place.bed._id, id);
    clash(e);
  }
  if (next.expectedMoveOut) await Bed.updateOne({ _id: place.bed._id, stay: next._id }, { vacatingOn: next.expectedMoveOut });
  await releaseStay(stay.bed, stay._id);
  await refreshTenant(stay.tenant);
  return { stay: next, place };
}

module.exports = { today, day, claimable, placeFor, book, cancelBooking, checkIn, moveIn, giveNotice, withdrawNotice, moveOut, transfer, refreshTenant, closeVisits };
