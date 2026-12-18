// A telecaller working their own leads. Mounted by telecalling.routes.js, which
// has already confirmed the signed-in person is an active telecaller and set
// `req.employee`. Every query here is limited to that employee on the server.
const router = require('express').Router();
const { z } = require('zod');
const Lead = require('../models/Lead');
const { CallLog, FollowUp, Activity, DISPOSITIONS, REACHED } = require('../models/TelecallingWork');
const { shapeQueuedLead, shapeFollowUp, shapeCall, shapeActivity, LEAD_POPULATE } = require('../services/telecalling/shape');
const followups = require('../services/telecalling/followups');
const calls = require('../services/telecalling/calls');
const recipients = require('../services/telecalling/recipients');
const { applyFilters } = require('../services/telecalling/filters');
const { history } = require('../services/telecalling/timeline');
const { writeAudit } = require('../services/audit');
const superfone = require('../services/superfone/client');
const { istNow } = require('../services/visitTime');
const { asyncHandler, paginate, HttpError, objectId } = require('../utils/helpers');

const { FINISHED } = require('../services/telecalling/assignment');

const id = objectId('Invalid id');
/** What a telecaller may set. `new` and `assigned` belong to assignment. */
const SETTABLE = ['contacted', 'interested', 'not-interested', 'follow-up', 'site-visit-requested', 'site-visit-scheduled', 'converted', 'lost', 'ready-for-reassignment'];
const NEEDS_REASON = ['not-interested', 'converted', 'lost'];
const text = (max) => z.string().trim().max(max);

/** Today in India, as the two moments it starts and ends. */
function istToday() {
  const start = new Date(`${istNow().date}T00:00:00+05:30`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

/** The lead, only if it is assigned to the signed-in telecaller. Anyone
 *  else's is answered as if it did not exist. */
async function myLead(req) {
  const lead = await Lead.findOne({ _id: id.parse(req.params.id), 'telecalling.assignee': req.employee._id })
    .select('+telecalling +rejections +reassignments').populate(LEAD_POPULATE).lean();
  if (!lead) throw new HttpError(404, 'Lead not found');
  return lead;
}

/** Writes to the lead only while it is still this telecaller's. */
async function updateMine(req, lead, update, extra = {}) {
  const r = await Lead.updateOne({ _id: lead._id, 'telecalling.assignee': req.employee._id, ...extra }, update);
  if (!r.matchedCount) throw new HttpError(409, 'This lead changed while you were working on it. Refresh and try again.');
}

const stillOpen = (lead) => {
  if (FINISHED.includes(lead.telecalling.status)) throw new HttpError(409, `This lead is ${lead.telecalling.status}. Ask your administrator to reopen it.`);
};
const log = (req, lead, type, message, change) => Activity.create({ lead: lead._id, by: req.user._id, type, text: message, ...change });
const words = (value) => value.replace(/-/g, ' ');

/* -------------------------------------------------------------- dashboard */

router.get('/me/dashboard', asyncHandler(async (req, res) => {
  const mine = { 'telecalling.assignee': req.employee._id };
  const pending = { employee: req.employee._id, state: 'scheduled' };
  const today = istToday();
  const now = new Date();
  const [open, untouched, interested, converted, dueToday, overdue, callsToday, upcoming] = await Promise.all([
    Lead.countDocuments({ ...mine, 'telecalling.status': { $nin: FINISHED } }),
    Lead.countDocuments({ ...mine, 'telecalling.status': 'assigned' }),
    Lead.countDocuments({ ...mine, 'telecalling.status': 'interested' }),
    Lead.countDocuments({ ...mine, 'telecalling.status': 'converted' }),
    FollowUp.countDocuments({ ...pending, dueAt: { $gte: now, $lt: today.end } }),
    FollowUp.countDocuments({ ...pending, dueAt: { $lt: now } }),
    // a click that neither Superfone nor the telecaller has said anything about is not counted
    CallLog.countDocuments({
      employee: req.employee._id, calledAt: { $gte: today.start, $lt: today.end },
      $or: [{ disposition: { $ne: null } }, { providerKey: { $ne: null } }],
    }),
    FollowUp.find(pending).sort({ dueAt: 1 }).limit(5).populate('lead', 'name phone').lean(),
  ]);
  res.json({
    data: {
      counts: { open, untouched, interested, converted, due_today: dueToday, overdue, calls_today: callsToday },
      next_followups: upcoming.filter((f) => f.lead).map(shapeFollowUp),
    },
  });
}));

/* ------------------------------------------------------------------ leads */

router.get('/me/leads', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = applyFilters({ 'telecalling.assignee': req.employee._id }, req.query);
  const [rows, total] = await Promise.all([
    Lead.find(filter).select('+telecalling +rejections +reassignments').sort({ 'telecalling.assignedAt': -1 }).skip(offset).limit(limit).populate(LEAD_POPULATE).lean(),
    Lead.countDocuments(filter),
  ]);
  res.json({ data: rows.map(shapeQueuedLead), meta: { page, limit, total } });
}));

router.get('/me/leads/:id', asyncHandler(async (req, res) => {
  const lead = await myLead(req);
  const [followUp, calls, activity] = await Promise.all([
    FollowUp.findOne({ lead: lead._id, state: 'scheduled' }).lean(),
    CallLog.find({ lead: lead._id }).sort({ calledAt: -1 }).limit(50).lean(),
    Activity.find({ lead: lead._id }).sort({ createdAt: -1, _id: -1 }).limit(100).populate('by', 'name').lean(),
  ]);
  res.json({
    data: {
      ...shapeQueuedLead(lead),
      calling_available: superfone.configured() && Boolean(req.employee.superfonePhone),
      follow_up: followUp ? shapeFollowUp(followUp) : null,
      calls: calls.map(shapeCall),
      activity: activity.map(shapeActivity),
      history: await history(lead),
      requirement: {
        purpose: lead.prefPurpose || null, city: lead.prefCity || null, locality: lead.prefLocality || null,
        bhk: lead.prefBhk || null, budget_min: lead.budgetMin ?? null, budget_max: lead.budgetMax ?? null, timeline: lead.timeline || null,
      },
      recipient_categories: recipients.categoriesFor(lead).map((key) => ({ key, label: recipients.LABEL[key] })),
    },
  });
}));

router.post('/me/leads/:id/status', asyncHandler(async (req, res) => {
  const d = z.object({ status: z.enum(SETTABLE), note: text(1000).optional() }).parse(req.body);
  const lead = await myLead(req);
  stillOpen(lead);
  if (NEEDS_REASON.includes(d.status) && !d.note) throw new HttpError(422, 'Add a short note saying why');
  const previous = lead.telecalling.status;
  const verification = Lead.schema.path('telecalling').schema.path('verification').schema.path('result').enumValues.includes(d.status)
    ? { 'telecalling.verification': { result: d.status, note: d.note, by: req.user._id, at: new Date() } } : {};
  await updateMine(req, lead, { 'telecalling.status': d.status, ...verification }, { 'telecalling.status': previous });
  if (FINISHED.includes(d.status)) {
    await followups.cancelPending(lead._id);
    await followups.syncNext(lead._id);
  }
  await log(req, lead, 'status', [`${words(previous)} → ${words(d.status)}`, d.note].filter(Boolean).join(': '), { from: previous, to: d.status });
  res.json({ data: { status: d.status } });
}));

router.post('/me/leads/:id/notes', asyncHandler(async (req, res) => {
  const { note } = z.object({ note: text(1000).min(1, 'Write a note first') }).parse(req.body);
  const lead = await myLead(req);
  await log(req, lead, 'note', note);
  res.status(201).json({ data: { ok: true } });
}));

router.post('/me/leads/:id/calls', asyncHandler(async (req, res) => {
  const d = z.object({ disposition: z.enum(DISPOSITIONS), note: text(1000).optional() }).parse(req.body);
  const lead = await myLead(req);
  stillOpen(lead);
  const call = await calls.recordResult({ lead, employee: req.employee, disposition: d.disposition, note: d.note });
  if (REACHED.includes(d.disposition)) await updateMine(req, lead, { $max: { 'telecalling.lastContactedAt': call.calledAt } });
  await log(req, lead, 'call', [`Call recorded: ${words(d.disposition)}`, d.note].filter(Boolean).join(': '));
  res.status(201).json({ data: shapeCall(call) });
}));

/** Click-to-call: the telecaller's own phone is told to dial the customer. */
router.post('/me/leads/:id/dial', asyncHandler(async (req, res) => {
  const lead = await myLead(req);
  stillOpen(lead);
  const call = await calls.dial({ lead, employee: req.employee, user: req.user });
  res.status(202).json({ data: shapeCall(call) });
}));

/* ----------------------------------------------------------- reassignment */

router.get('/me/leads/:id/recipients', asyncHandler(async (req, res) => {
  const lead = await myLead(req);
  res.json({ data: await recipients.eligible(lead, String(req.query.category || ''), String(req.query.q || '').trim().slice(0, 80)) });
}));

router.post('/me/leads/:id/reassign', asyncHandler(async (req, res) => {
  const d = z.object({ category: z.enum(['agent', 'owner', 'builder', 'service']), user_id: id, note: text(500).optional() }).parse(req.body);
  const lead = await myLead(req);
  if (lead.telecalling.status !== 'ready-for-reassignment') throw new HttpError(409, 'Mark the lead ready for reassignment first');
  const to = await recipients.reassign(lead._id, { category: d.category, userId: d.user_id, note: d.note }, req.user,
    { 'telecalling.assignee': req.employee._id });
  await writeAudit(req, { targetUser: to.id, action: 'telecalling_lead_reassign', reason: `lead ${lead._id}` });
  res.json({ data: { status: 'reassigned', to } });
}));

/* ------------------------------------------------------------- follow-ups */

const dueAt = z.string().datetime({ offset: true, message: 'Pick a date and time' }).transform((v) => new Date(v))
  .refine((v) => v.getTime() > Date.now() - 60 * 1000, 'Pick a time in the future')
  .refine((v) => v.getTime() < Date.now() + 366 * 24 * 60 * 60 * 1000, 'Pick a time within a year');
const when = (date) => date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

router.post('/me/leads/:id/followups', asyncHandler(async (req, res) => {
  const d = z.object({ due_at: dueAt, note: text(500).optional() }).parse(req.body);
  const lead = await myLead(req);
  stillOpen(lead);
  let followUp;
  try {
    followUp = await FollowUp.create({ lead: lead._id, employee: req.employee._id, dueAt: d.due_at, note: d.note || undefined });
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'This lead already has a follow-up. Reschedule it instead.');
    throw e;
  }
  await followups.syncNext(lead._id);
  // a lead being verified moves on once the next call is booked
  if (lead.telecalling.trigger && ['assigned', 'contacted'].includes(lead.telecalling.status)) {
    await updateMine(req, lead, { 'telecalling.status': 'follow-up' }, { 'telecalling.status': lead.telecalling.status });
  }
  await log(req, lead, 'followup', [`Follow-up set for ${when(d.due_at)}`, d.note].filter(Boolean).join(': '));
  res.status(201).json({ data: shapeFollowUp(followUp.toObject()) });
}));

/** Reschedule, complete or cancel. */
router.patch('/me/followups/:id', asyncHandler(async (req, res) => {
  const d = z.discriminatedUnion('action', [
    z.object({ action: z.literal('reschedule'), due_at: dueAt, note: text(500).optional() }),
    z.object({ action: z.literal('complete') }),
    z.object({ action: z.literal('cancel') }),
  ]).parse(req.body);
  const change = d.action === 'reschedule'
    ? { $set: { dueAt: d.due_at, ...(d.note !== undefined ? { note: d.note } : {}) }, $unset: { reminderSentAt: 1 } }
    : { $set: { state: d.action === 'complete' ? 'completed' : 'cancelled', closedAt: new Date() } };
  const followUp = await FollowUp.findOneAndUpdate(
    { _id: id.parse(req.params.id), employee: req.employee._id, state: 'scheduled' }, change, { new: true }
  ).lean();
  if (!followUp) throw new HttpError(404, 'Follow-up not found, or already closed');
  await followups.syncNext(followUp.lead);
  const done = d.action === 'reschedule' ? `Follow-up moved to ${when(d.due_at)}` : `Follow-up ${d.action === 'complete' ? 'completed' : 'cancelled'}`;
  await log(req, { _id: followUp.lead }, 'followup', done);
  res.json({ data: shapeFollowUp(followUp) });
}));

const VIEWS = {
  overdue: () => ({ filter: { state: 'scheduled', dueAt: { $lt: new Date() } }, sort: { dueAt: 1 } }),
  today: () => ({ filter: { state: 'scheduled', dueAt: { $gte: new Date(), $lt: istToday().end } }, sort: { dueAt: 1 } }),
  upcoming: () => ({ filter: { state: 'scheduled', dueAt: { $gte: istToday().end } }, sort: { dueAt: 1 } }),
  done: () => ({ filter: { state: { $in: ['completed', 'cancelled'] } }, sort: { closedAt: -1 } }),
};

router.get('/me/followups', asyncHandler(async (req, res) => {
  const view = req.query.view || 'overdue';
  if (!Object.hasOwn(VIEWS, view)) throw new HttpError(400, 'Invalid view');
  const { page, limit, offset } = paginate(req.query);
  const { filter, sort } = VIEWS[view]();
  const mine = { ...filter, employee: req.employee._id };
  const [rows, total] = await Promise.all([
    FollowUp.find(mine).sort(sort).skip(offset).limit(limit).populate('lead', 'name phone').lean(),
    FollowUp.countDocuments(mine),
  ]);
  res.json({ data: rows.filter((f) => f.lead).map(shapeFollowUp), meta: { page, limit, total } });
}));

/* ------------------------------------------------------------------ calls */

router.get('/me/calls', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { employee: req.employee._id };
  const [rows, total] = await Promise.all([
    CallLog.find(filter).sort({ calledAt: -1 }).skip(offset).limit(limit).populate('lead', 'name phone').lean(),
    CallLog.countDocuments(filter),
  ]);
  res.json({ data: rows.map(shapeCall), meta: { page, limit, total } });
}));

module.exports = router;
