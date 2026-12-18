// The two ways an existing lead comes back to RNI's telecallers: nobody has
// followed it up for too long, or the person holding it turned it down. Both
// put it in the one telecalling queue and are shared out by the one
// round-robin (assignment.js). The lead itself is never copied or deleted.
const Lead = require('../../models/Lead');
const Notification = require('../../models/Notification');
const TelecallingEmployee = require('../../models/TelecallingEmployee');
const TelecallingAssignment = require('../../models/TelecallingAssignment');
const { Activity } = require('../../models/TelecallingWork');
const assignment = require('./assignment');
const { HttpError } = require('../../utils/helpers');

const DAY = 24 * 60 * 60 * 1000;
const BATCH = 200;
/** The lister's stages that mean there is nothing left to chase. */
const LISTER_CLOSED = ['booked', 'closed', 'lost'];
const REJECTING_ROLES = ['agent', 'owner', 'builder', 'service'];
const REJECTION_REASONS = {
  'not-serviceable': 'I cannot serve this requirement',
  'outside-area': 'Outside my area',
  unreachable: 'Could not reach the customer',
  'budget-mismatch': 'Budget does not match',
  'not-genuine': 'Does not look like a genuine enquiry',
  other: 'Other',
};

/** Days without a follow-up before a lead is taken up. 0 switches the sweep off. */
function staleDays() {
  const set = String(process.env.TELECALLING_STALE_DAYS ?? '').trim();
  const n = Number(set);
  return set !== '' && Number.isFinite(n) && n >= 0 ? n : 15;
}

/** Telecallers only phone people who agreed to it (decision D4). Set
 *  TELECALLING_REQUIRE_CONSENT=false to take up older leads as well. */
const consentRequired = () => String(process.env.TELECALLING_REQUIRE_CONSENT || '').trim().toLowerCase() !== 'false';
const consentFilter = () => (consentRequired() ? { consentAt: { $ne: null } } : {});

/**
 * Puts a lead in the queue for `trigger`. A lead that has never been there
 * starts as new; one that was passed on earlier comes back as new; one a
 * telecaller still holds keeps its place and only records the trigger.
 * Each write is conditional, so the same lead is never queued twice.
 * @returns 'queued' | 'already' | 'ineligible'
 */
async function enqueue(leadId, trigger, match = {}) {
  const now = new Date();
  const eligible = { _id: leadId, status: { $nin: LISTER_CLOSED }, ...consentFilter(), ...match };

  const fresh = await Lead.updateOne(
    { ...eligible, 'telecalling.status': { $exists: false } },
    { $set: { telecalling: { status: 'new', channel: 'website', queuedAt: now, trigger, triggeredAt: now } } }
  );
  if (fresh.modifiedCount) return 'queued';

  const before = await Lead.findOneAndUpdate(
    { ...eligible, 'telecalling.status': 'reassigned' },
    {
      $set: { 'telecalling.status': 'new', 'telecalling.queuedAt': now, 'telecalling.trigger': trigger, 'telecalling.triggeredAt': now },
      $unset: {
        'telecalling.assignee': 1, 'telecalling.assignedAt': 1, 'telecalling.verification': 1, 'telecalling.lastContactedAt': 1,
      },
    }
  ).select('+telecalling').lean();
  if (before) {
    if (before.telecalling.assignee) {
      await TelecallingAssignment.create({ lead: leadId, from: before.telecalling.assignee, method: 'released', reason: 'Back in the queue', trigger });
    }
    return 'queued';
  }

  // a rejection is news to whoever holds the lead; silence is not
  if (trigger === 'USER_REJECTED') {
    const held = await Lead.updateOne(
      { ...eligible, 'telecalling.status': { $nin: assignment.FINISHED, $exists: true } },
      { $set: { 'telecalling.trigger': trigger, 'telecalling.triggeredAt': now } }
    );
    if (held.matchedCount) return 'already';
  }
  return 'ineligible';
}

/** Leads nobody has followed up for more than `staleDays()` days. */
function staleFilter(now = new Date()) {
  const cutoff = new Date(now.getTime() - staleDays() * DAY);
  return {
    status: { $nin: LISTER_CLOSED },
    ...consentFilter(),
    $and: [
      // never been queued, or passed on long enough ago to have been followed up
      { $or: [{ 'telecalling.status': { $exists: false } }, { 'telecalling.status': 'reassigned', 'telecalling.reassignedAt': { $lt: cutoff } }] },
      { $or: [{ lastFollowupAt: { $lt: cutoff } }, { lastFollowupAt: null, createdAt: { $lt: cutoff } }] },
    ],
  };
}

/**
 * Queues one batch of stale leads, oldest first, and shares them out.
 * @returns how many were queued
 */
async function sweepStale({ now = new Date(), limit = BATCH } = {}) {
  if (!staleDays()) return 0;
  const filter = staleFilter(now);
  const due = await Lead.find(filter).sort({ createdAt: 1 }).limit(limit).select('_id').lean();
  let queued = 0;
  // the filter goes into the write too: a follow-up logged meanwhile wins
  for (const { _id } of due) if (await enqueue(_id, 'STALE_NO_FOLLOWUP', filter) === 'queued') queued += 1;
  await assignment.assignTriggered();
  return queued;
}

/** Has this user turned the lead down? Needs `rejections` selected. */
const rejectedBy = (lead, userId) => (lead.rejections || []).some((r) => String(r.by) === String(userId));

/**
 * A portal user turns down a lead that is theirs. It is recorded on the lead,
 * and if they were the one holding it, it goes to a telecaller at once.
 */
async function reject(leadId, user, { code, note }) {
  if (!REJECTING_ROLES.includes(user.role)) throw new HttpError(403, 'Only agents, owners, builders and service providers can reject a lead');
  const lead = await Lead.findById(leadId).select('+rejections receiver assignedTo status').lean();
  const mine = lead && [lead.receiver, lead.assignedTo].some((id) => String(id || '') === String(user._id));
  if (!mine) throw new HttpError(404, 'Lead not found');
  if (LISTER_CLOSED.includes(lead.status)) throw new HttpError(409, `A ${lead.status} lead cannot be rejected`);

  const reason = [REJECTION_REASONS[code], note].filter(Boolean).join(': ').slice(0, 600);
  const holder = String(lead.assignedTo || lead.receiver) === String(user._id);
  const r = await Lead.updateOne(
    { _id: lead._id, 'rejections.by': { $ne: user._id }, status: { $nin: LISTER_CLOSED } },
    {
      $push: { rejections: { by: user._id, role: user.role, reason, at: new Date() } },
      ...(String(lead.assignedTo || '') === String(user._id) ? { $unset: { assignedTo: 1, assignReason: 1 } } : {}),
    }
  );
  if (!r.modifiedCount) throw new HttpError(409, 'You have already rejected this lead');
  if (!holder) return { queued: false };

  const outcome = await enqueue(lead._id, 'USER_REJECTED');
  if (outcome === 'ineligible') return { queued: false };
  await Activity.create({ lead: lead._id, by: user._id, type: 'note', text: `Rejected by ${user.role}: ${reason}`.slice(0, 1200) });
  // the rejection is saved; a failure from here on is picked up by the scheduler
  try {
    if (outcome === 'already') await tellHolder(lead._id);
    await assignment.assignTriggered();
  } catch (e) {
    console.error('[telecalling] could not assign a rejected lead yet:', e.message);
  }
  return { queued: true };
}

async function tellHolder(leadId) {
  const lead = await Lead.findById(leadId).select('+telecalling name').lean();
  const employee = lead?.telecalling?.assignee && await TelecallingEmployee.findById(lead.telecalling.assignee).select('user').lean();
  if (!employee) return;
  await Notification.create({
    user: employee.user, kind: 'system', title: `A lead of yours was rejected: ${lead.name}`, link: `/dashboard/telecalling/leads/${leadId}`,
  });
}

module.exports = {
  REJECTION_REASONS, REJECTING_ROLES, LISTER_CLOSED, staleDays, consentRequired, staleFilter, enqueue, sweepStale, reject, rejectedBy,
};
