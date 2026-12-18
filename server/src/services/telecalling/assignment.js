// Handing queued leads to telecallers, by hand or in turn.
const Lead = require('../../models/Lead');
const Notification = require('../../models/Notification');
const TelecallingEmployee = require('../../models/TelecallingEmployee');
const TelecallingAssignment = require('../../models/TelecallingAssignment');
const TelecallingSettings = require('../../models/TelecallingSettings');
const { istNow } = require('../visitTime');
const followups = require('./followups');
const { HttpError } = require('../../utils/helpers');

const FINISHED = ['converted', 'lost', 'reassigned'];
const BATCH = 200;
const LOCK_MS = 60 * 1000;

const minutesOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/** Is it inside this person's working hours, India time? */
function atWork(employee, now = istNow()) {
  const day = new Date(`${now.date}T00:00:00Z`).getUTCDay();
  return employee.workingDays.includes(day)
    && now.minutes >= minutesOf(employee.workStart) && now.minutes <= minutesOf(employee.workEnd);
}

/**
 * WHO may receive the leads of a telecaller who has left. This is a business
 * decision that has not been made, so the rule is kept in one place and the
 * current behaviour stays the default. Set TELECALLING_HANDOVER_ELIGIBILITY to:
 *
 *   working-hours  (default, today's behaviour) an ACTIVE employee who is inside
 *                  their working hours. Their live status (offline, on a break)
 *                  is not looked at.
 *   available      as above, and whose live status is available, busy or on-call:
 *                  not offline and not on a break.
 *   any-active     any ACTIVE employee, whatever the time or live status.
 *
 * Capacity is respected in every mode. A lead nobody is eligible for stays in
 * the handover list (visible to admins, and an admin can assign it by hand at
 * any time) until someone is.
 */
const HANDOVER_POLICIES = ['working-hours', 'available', 'any-active'];
const handoverPolicy = () => {
  const named = String(process.env.TELECALLING_HANDOVER_ELIGIBILITY || '').trim().toLowerCase();
  return HANDOVER_POLICIES.includes(named) ? named : 'working-hours';
};
function eligibleForHandover(employee, clock, policy = handoverPolicy()) {
  if (employee.employmentStatus !== 'active') return false;
  if (policy === 'any-active') return true;
  if (!atWork(employee, clock)) return false;
  if (policy === 'available') return !['offline', 'on-break'].includes(employee.activityStatus);
  return true;
}

/**
 * Moves one queued lead to `to` (an employee, or null for back to the queue).
 * The write only succeeds if nobody changed the lead since it was read, so a
 * lead always has at most one telecaller.
 * @returns whether anything changed
 */
async function setAssignee(leadId, to, { method, by, reason, handover } = {}) {
  const lead = await Lead.findById(leadId).select('+telecalling').lean();
  if (!lead?.telecalling) throw new HttpError(404, 'This lead is not in the telecalling queue');
  const { status, assignee: from } = lead.telecalling;
  if (FINISHED.includes(status)) throw new HttpError(409, `A ${status} lead cannot be reassigned`);
  if (String(from || '') === String(to?._id || '')) return false;

  const update = to
    ? {
      $set: { 'telecalling.assignee': to._id, 'telecalling.assignedAt': new Date(), ...(status === 'new' ? { 'telecalling.status': 'assigned' } : {}) },
      $unset: { 'telecalling.handover': 1 },
    }
    : {
      $unset: { 'telecalling.assignee': 1, 'telecalling.assignedAt': 1 },
      $set: { ...(status === 'assigned' ? { 'telecalling.status': 'new' } : {}), ...(handover ? { 'telecalling.handover': true } : {}) },
    };
  const r = await Lead.updateOne({ _id: lead._id, 'telecalling.assignee': from || null, 'telecalling.status': status }, update);
  if (!r.modifiedCount) throw new HttpError(409, 'Someone else just changed this lead. Refresh and try again.');

  await followups.handOver(lead._id, to?._id);
  await TelecallingAssignment.create({
    lead: lead._id, from, to: to?._id, method, by, reason: reason || undefined, trigger: lead.telecalling.trigger,
  });
  return true;
}

/** One notice per person per run, however many leads they got. */
async function tellAssignee(employee, count, handedOver = false) {
  const what = count === 1 ? 'A lead was' : `${count} leads were`;
  await Notification.create({
    user: employee.user,
    kind: 'system',
    title: handedOver
      ? `${what} handed over to you`
      : count === 1 ? 'A new lead was assigned to you' : `${count} new leads were assigned to you`,
    link: '/dashboard/telecalling',
  });
}

async function settings() {
  try {
    return await TelecallingSettings.findOneAndUpdate({ key: 'default' }, { $setOnInsert: { key: 'default' } }, { upsert: true, new: true }).lean();
  } catch (e) {
    if (e.code !== 11000) throw e;
    return TelecallingSettings.findOne({ key: 'default' }).lean();
  }
}

/**
 * Shares the unassigned queue, oldest lead first, among active telecallers who
 * are within working hours and below capacity. Whoever waited longest goes next.
 * With `handover`, only the leads left by terminated telecallers are shared.
 * With `triggered`, only those a follow-up or rejection trigger put there.
 * Anyone on a break is passed over (except as the handover policy says).
 * @returns {{ assigned: number, waiting: number, busy?: boolean }}
 */
async function roundRobin({ by, handover = false, triggered = false } = {}) {
  await settings();
  const now = new Date();
  const lock = await TelecallingSettings.findOneAndUpdate(
    { key: 'default', $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }] },
    { lockedUntil: new Date(now.getTime() + LOCK_MS) }
  ).lean();
  const unassigned = {
    'telecalling.status': { $exists: true, $nin: FINISHED }, 'telecalling.assignee': null,
    ...(handover ? { 'telecalling.handover': true } : {}),
    ...(triggered ? { 'telecalling.trigger': { $in: Lead.TRIGGERS } } : {}),
  };
  if (!lock) return { assigned: 0, waiting: await Lead.countDocuments(unassigned), busy: true };

  try {
    const clock = istNow();
    const team = (await TelecallingEmployee.find({ employmentStatus: 'active' }).sort({ lastAssignedAt: 1, createdAt: 1 }).lean())
      .filter((e) => (handover ? eligibleForHandover(e, clock) : atWork(e, clock) && e.activityStatus !== 'on-break'));
    const open = await Lead.aggregate([
      { $match: { 'telecalling.assignee': { $in: team.map((e) => e._id) }, 'telecalling.status': { $nin: FINISHED } } },
      { $group: { _id: '$telecalling.assignee', n: { $sum: 1 } } },
    ]);
    const load = new Map(open.map((o) => [String(o._id), o.n]));
    const hasRoom = (e) => (load.get(String(e._id)) || 0) < e.capacity;

    const leads = await Lead.find(unassigned).sort({ 'telecalling.queuedAt': 1 }).limit(BATCH).select('_id').lean();
    const given = new Map();
    let assigned = 0;
    for (const lead of leads) {
      const at = team.findIndex(hasRoom);
      if (at < 0) break;
      const [next] = team.splice(at, 1);
      team.push(next); // to the back of the line
      try {
        const reason = handover ? 'Handed over after a termination' : undefined;
        if (!(await setAssignee(lead._id, next, { method: 'round-robin', by, reason }))) continue;
      } catch (e) {
        if (e.status === 409) continue; // taken by hand while we were working
        throw e;
      }
      assigned += 1;
      load.set(String(next._id), (load.get(String(next._id)) || 0) + 1);
      given.set(next, (given.get(next) || 0) + 1);
      await TelecallingEmployee.updateOne({ _id: next._id }, { lastAssignedAt: new Date() });
    }
    for (const [employee, count] of given) await tellAssignee(employee, count, handover);
    return { assigned, waiting: await Lead.countDocuments(unassigned) };
  } finally {
    await TelecallingSettings.updateOne({ key: 'default' }, { $unset: { lockedUntil: 1 } });
  }
}

async function autoAssignIfEnabled() {
  if (!(await settings()).autoAssign) return null;
  return roundRobin();
}

/**
 * Shares the triggered leads that are waiting, whether or not automatic
 * assignment of new enquiries is on. If another assignment run holds the lock,
 * waits a moment for it, so a rejected lead is not left until the next sweep.
 */
async function assignTriggered() {
  const waiting = () => Lead.exists({
    'telecalling.trigger': { $in: Lead.TRIGGERS }, 'telecalling.assignee': null, 'telecalling.status': { $nin: FINISHED },
  });
  for (let attempt = 0; attempt < 20 && await waiting(); attempt += 1) {
    const result = await roundRobin({ triggered: true });
    if (!result.busy) return result;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { assigned: 0 };
}

/**
 * Returns everything a leaving telecaller still holds to the queue. Each lead
 * is moved on its own, so running this again finishes an interrupted run.
 * Leads of a terminated telecaller are marked to be handed to someone else.
 * @returns how many leads were released
 */
async function releaseAll(employee, { by, reason } = {}) {
  const held = await Lead.find({ 'telecalling.assignee': employee._id, 'telecalling.status': { $nin: FINISHED } }).select('_id').lean();
  const handover = employee.employmentStatus === 'terminated';
  let released = 0;
  for (const lead of held) {
    try {
      if (await setAssignee(lead._id, null, { method: 'released', by, reason, handover })) released += 1;
    } catch (e) {
      if (e.status !== 409) throw e; // changed under us: the next recovery run takes it
    }
  }
  return released;
}

const waitingForHandover = () => Lead.countDocuments({
  'telecalling.handover': true, 'telecalling.assignee': null, 'telecalling.status': { $nin: FINISHED },
});

/** Shares the leads of terminated telecallers, whether or not automatic
 *  assignment is on. What nobody can take now waits for the next run. */
async function handOverWaiting({ by } = {}) {
  if (!(await waitingForHandover())) return { assigned: 0, waiting: 0 };
  return roundRobin({ by, handover: true });
}

/**
 * Finishes anything a termination or deactivation did not: leads still held by
 * someone who has left (an interrupted request, a restart, a lead given to them
 * at the same moment), and handed-over leads nobody could take yet.
 */
async function recover() {
  const gone = await TelecallingEmployee.find({ employmentStatus: { $in: ['terminated', 'inactive'] } }).select('employmentStatus').lean();
  const holding = await Lead.distinct('telecalling.assignee', {
    'telecalling.assignee': { $in: gone.map((e) => e._id) }, 'telecalling.status': { $nin: FINISHED },
  });
  const left = new Set(holding.map(String));
  let released = 0;
  for (const employee of gone.filter((e) => left.has(String(e._id)))) {
    released += await releaseAll(employee, { reason: 'No longer on the team' });
  }
  const { assigned } = await handOverWaiting();
  if (released) await autoAssignIfEnabled();
  return { released, assigned };
}

/** Picks up leads that arrived outside working hours. Harmless on several instances. */
function startScheduler(everyMs = 5 * 60 * 1000) {
  const run = () => autoAssignIfEnabled().catch((e) => console.error('[telecalling] assignment run failed:', e.message));
  const remind = () => followups.sendDueReminders().catch((e) => console.error('[telecalling] reminder run failed:', e.message));
  setInterval(remind, 60 * 1000).unref();
  const finishHandovers = () => recover().catch((e) => console.error('[telecalling] handover run failed:', e.message));
  finishHandovers(); // a restart may have interrupted one
  setInterval(finishHandovers, 60 * 1000).unref();
  // required here: the call services are not needed to assign leads
  // leads nobody has followed up: looked for at start-up and hourly. Intake
  // skips whatever is already queued, so repeating it (or several servers) is safe.
  const intake = require('./intake');
  const sweep = () => intake.sweepStale().catch((e) => console.error('[telecalling] follow-up sweep failed:', e.message));
  sweep();
  setInterval(sweep, 60 * 60 * 1000).unref();
  setInterval(() => assignTriggered().catch((e) => console.error('[telecalling] triggered assignment failed:', e.message)), everyMs).unref();
  const events = require('./events');
  const calls = require('./calls');
  setInterval(() => Promise.all([events.processDue(), calls.clearStaleOnCall()])
    .catch((e) => console.error('[telecalling] call event run failed:', e.message)), 60 * 1000).unref();
  return setInterval(run, everyMs).unref();
}

module.exports = {
  FINISHED, assignTriggered, HANDOVER_POLICIES, handoverPolicy, eligibleForHandover, atWork, setAssignee, tellAssignee, settings, roundRobin, autoAssignIfEnabled, releaseAll,
  handOverWaiting, waitingForHandover, recover, startScheduler,
};
