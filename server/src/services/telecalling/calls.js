// One record per phone call, however it is first heard of: a click on "Call", a
// result the telecaller types in, or an event from Superfone. Superfone's final
// disposition and duration come only from ALL_CALLS and MISSED_CALL.
const Lead = require('../../models/Lead');
const TelecallingEmployee = require('../../models/TelecallingEmployee');
const { CallLog, Activity } = require('../../models/TelecallingWork');
const superfone = require('../superfone/client');
const { HttpError } = require('../../utils/helpers');

const FINAL_EVENTS = ['ALL_CALLS', 'MISSED_CALL'];
const CALL_EVENTS = [...FINAL_EVENTS, 'CDR_RECORDING_AVAILABLE'];
const MINUTE = 60 * 1000;
/** How long a click blocks the next one if nothing is heard about it. */
const OPEN_FOR = 3 * MINUTE;
/** How long a telecaller is shown "on call" if no result arrives. */
const ON_CALL_FOR = 15 * MINUTE;

const e164 = (tenDigits) => `+91${tenDigits}`;
/** An Indian number as the 10 digits leads and telecallers are stored with;
 *  anything else is returned unchanged so it cannot match the wrong person. */
function localNumber(value) {
  const text = typeof value === 'string' ? value.trim().slice(0, 20) : '';
  const digits = text.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 10) return digits;
  return text || undefined;
}

const str = (value, max = 100) => (typeof value === 'string' && value ? value.slice(0, max) : undefined);
const date = (value) => { const d = str(value) ? new Date(value) : null; return d && !Number.isNaN(d.getTime()) ? d : undefined; };
const seconds = (value) => (Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined);
const defined = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined));
const duplicate = (e) => e.code === 11000;

/** Superfone's own identifier for a call. */
const providerKeyOf = (payload) => str(payload.cdr_uuid) || (Number.isFinite(payload.cdr_id) ? `id:${payload.cdr_id}` : undefined);
/** Spoken to, as the phone system saw it. */
const verified = (call) => call.providerDisposition === 'ANSWER' && call.duration > 0;

/**
 * Asks Superfone to dial this lead from the telecaller's phone. The call is
 * recorded as unconfirmed until an event says what happened.
 */
async function dial({ lead, employee, user }) {
  if (!superfone.configured()) throw new HttpError(503, 'Superfone calling is not set up');
  if (!employee.superfonePhone) throw new HttpError(422, 'Your Superfone number is not set up. Ask your administrator.');

  await CallLog.updateMany({ employee: employee._id, open: true, calledAt: { $lt: new Date(Date.now() - OPEN_FOR) } }, { $unset: { open: 1 } });
  let call;
  try {
    call = await CallLog.create({
      lead: lead._id, employee: employee._id, source: 'superfone', direction: 'outbound', customerPhone: lead.phone, open: true,
    });
  } catch (e) {
    if (duplicate(e)) throw new HttpError(409, 'A call you started is still in progress. Wait a moment, or record how it went.');
    throw e;
  }

  try {
    const { requestUuid } = await superfone.triggerCall({ customerNumber: e164(lead.phone), userNumber: e164(employee.superfonePhone) });
    if (requestUuid) await CallLog.updateOne({ _id: call._id }, { requestUuid });
  } catch (e) {
    // a refused request never became a call; an unanswered one may have
    if (!e.unknown) await CallLog.deleteOne({ _id: call._id, providerKey: null });
    throw e;
  }
  await TelecallingEmployee.updateOne({ _id: employee._id, activityStatus: { $ne: 'on-call' } }, { activityStatus: 'on-call', activityChangedAt: new Date() });
  await Activity.create({ lead: lead._id, by: user._id, type: 'call', text: 'Call started with Superfone' });
  return CallLog.findById(call._id).lean();
}

/**
 * What the telecaller says happened. Attached to the call Superfone knows about,
 * if there is a recent one still without a result, so one call is not counted
 * twice.
 */
async function recordResult({ lead, employee, disposition, note }) {
  const result = defined({ disposition, note: note || undefined });
  const existing = await CallLog.findOneAndUpdate(
    { lead: lead._id, employee: employee._id, source: 'superfone', disposition: null, calledAt: { $gte: new Date(Date.now() - 60 * MINUTE) } },
    { $set: result, $unset: { open: 1 } },
    { new: true, sort: { calledAt: -1 } }
  ).lean();
  if (existing) return existing;
  const created = await CallLog.create({ lead: lead._id, employee: employee._id, customerPhone: lead.phone, ...result });
  return created.toObject();
}

/** The lead a call belongs to, only when there is no doubt which. */
async function leadFor(customer, employee) {
  if (!customer) return undefined;
  const rows = await Lead.find({ phone: customer, 'telecalling.status': { $exists: true } }).select('+telecalling').limit(20).lean();
  const mine = employee ? rows.filter((l) => String(l.telecalling.assignee) === String(employee._id)) : [];
  if (mine.length === 1) return mine[0]._id;
  return !mine.length && rows.length === 1 ? rows[0]._id : undefined;
}

/** Finds the record this event is about, or makes one. */
async function findOrCreate({ key, requestUuid, direction, customer, employee, start }) {
  const known = await CallLog.findOne({ providerKey: key });
  if (known) return known;

  const claim = (filter) => CallLog.findOneAndUpdate(
    { providerKey: null, ...filter }, { providerKey: key, $unset: { open: 1 } }, { new: true, sort: { calledAt: -1 } }
  );
  if (requestUuid) {
    const byRequest = await claim({ requestUuid });
    if (byRequest) return byRequest;
  }
  if (employee && customer) {
    const around = (from, to) => ({ $gte: new Date(start.getTime() - from), $lte: new Date(start.getTime() + to) });
    const who = { employee: employee._id, customerPhone: customer };
    // Superfone's reference does not always come back on the event, so a click
    // is also matched by who called whom and when.
    const clicked = direction === 'outbound' && await claim({ ...who, source: 'superfone', calledAt: around(10 * MINUTE, 2 * MINUTE) });
    if (clicked) return clicked;
    const typed = await claim({ ...who, source: 'manual', calledAt: around(15 * MINUTE, 15 * MINUTE) });
    if (typed) return typed;
  }
  return CallLog.create({
    providerKey: key, source: 'superfone', direction, customerPhone: customer,
    employee: employee?._id, lead: await leadFor(customer, employee), calledAt: start,
  });
}

/** Applies one stored call event. Safe to run again, and in any order. */
async function applyEvent(event, payload, recordingUrl) {
  const key = providerKeyOf(payload);
  if (!key) throw new Error('The event has no call identifier');
  const direction = payload.cdr_call_type === 'INBOUND' ? 'inbound' : 'outbound';
  const customer = localNumber(payload.cdr_phone);
  const staff = localNumber(payload.staff_phone);
  const employee = staff ? await TelecallingEmployee.findOne({ superfonePhone: staff }).sort({ terminatedAt: 1, updatedAt: -1 }).lean() : null;
  const startedAt = date(payload.cdr_start);
  const requestUuid = str(payload.cdr_request_uuid);

  let call;
  const find = () => findOrCreate({ key, requestUuid, direction, customer, employee, start: startedAt || new Date() });
  try { call = await find(); } catch (e) { if (!duplicate(e)) throw e; call = await find(); } // another event for the same call got there first

  const set = defined({
    source: 'superfone',
    direction,
    customerPhone: customer,
    requestUuid: call.requestUuid || requestUuid,
    startedAt,
    calledAt: startedAt,
    employee: call.employee || employee?._id,
    lead: call.lead || await leadFor(customer, employee),
  });
  if (FINAL_EVENTS.includes(event)) {
    Object.assign(set, defined({
      providerDisposition: str(payload.cdr_disposition, 40),
      duration: seconds(payload.cdr_duration),
      answeredAt: date(payload.cdr_answer),
      endedAt: date(payload.cdr_end),
    }));
  } else {
    // on this event the disposition and duration may be out of date, so only the recording is taken
    Object.assign(set, defined({
      recordingUrl: str(recordingUrl, 4000),
      recordingUrlExpiresAt: date(payload.cdr_recording_url_expires_at),
      recordingDeletesAt: date(payload.cdr_recording_expire_at),
    }));
  }
  const saved = await CallLog.findOneAndUpdate({ _id: call._id }, { $set: set, $unset: { open: 1 } }, { new: true }).lean();
  if (FINAL_EVENTS.includes(event)) await afterResult(saved);
  return saved;
}

/** What a finished call changes elsewhere. */
async function afterResult(call) {
  if (call.employee) {
    await TelecallingEmployee.updateOne({ _id: call.employee, activityStatus: 'on-call' }, { activityStatus: 'available', activityChangedAt: new Date() });
  }
  if (!call.lead) return;
  if (verified(call)) {
    await Lead.updateOne({ _id: call.lead, 'telecalling.status': { $exists: true } }, { $max: { 'telecalling.lastContactedAt': call.calledAt } });
  }
  // once per call, although ALL_CALLS and MISSED_CALL may both arrive
  const first = await CallLog.updateOne({ _id: call._id, noted: { $ne: true } }, { noted: true });
  if (!first.modifiedCount) return;
  const employee = call.employee ? await TelecallingEmployee.findById(call.employee).select('user').lean() : null;
  const how = verified(call) ? `answered, ${call.duration}s` : 'not answered';
  await Activity.create({ lead: call.lead, by: employee?.user, type: 'call', text: `Superfone: ${call.direction} call ${how}` });
}

/** Takes "on call" off anyone whose result never arrived. */
const clearStaleOnCall = (now = new Date()) => TelecallingEmployee.updateMany(
  { activityStatus: 'on-call', activityChangedAt: { $lt: new Date(now.getTime() - ON_CALL_FOR) } },
  { activityStatus: 'available', activityChangedAt: now }
);

/**
 * A link to one call's recording, valid for a short time. Superfone's links
 * expire, so an old one is replaced by asking again where that is possible.
 */
async function recordingLink(callId, now = new Date()) {
  const call = await CallLog.findById(callId).select('+recordingUrl').lean();
  if (!call) throw new HttpError(404, 'Call not found');
  const none = () => new HttpError(404, 'No recording is available for this call');
  if (call.recordingDeletesAt && call.recordingDeletesAt <= now) throw new HttpError(404, 'Superfone has deleted this recording');
  if (call.recordingUrl && call.recordingUrlExpiresAt > now) return { call, url: call.recordingUrl, expiresAt: call.recordingUrlExpiresAt };
  if (!call.requestUuid || !superfone.configured()) throw none();
  let info;
  try {
    info = await superfone.getCallInfo(call.requestUuid);
  } catch (e) {
    throw e.status === 422 ? none() : e; // Superfone has no call under that reference
  }
  if (!['OK', 'EARLY_MEDIA_ONLY'].includes(info.recording_status) || !str(info.recording_url, 4000)) throw none();
  return { call, url: info.recording_url, expiresAt: date(info.recording_url_expires_at) || null };
}

module.exports = {
  CALL_EVENTS, providerKeyOf, verified, localNumber, dial, recordResult, applyEvent, clearStaleOnCall, recordingLink,
};
