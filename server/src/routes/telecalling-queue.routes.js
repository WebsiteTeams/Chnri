// The telecalling queue: leads, assignment, settings and RNI-managed listings.
// Mounted by telecalling.routes.js, which has already checked who is asking.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const Lead = require('../models/Lead');
const Property = require('../models/Property');
const Project = require('../models/Project');
const TelecallingEmployee = require('../models/TelecallingEmployee');
const TelecallingAssignment = require('../models/TelecallingAssignment');
const TelecallingSettings = require('../models/TelecallingSettings');
const assignment = require('../services/telecalling/assignment');
const { openLead } = require('../services/enquiry');
const { writeAudit } = require('../services/audit');
const { shapeQueuedLead, shapeActivity, shapeCall, LEAD_POPULATE } = require('../services/telecalling/shape');
const calls = require('../services/telecalling/calls');
const recipients = require('../services/telecalling/recipients');
const { applyFilters } = require('../services/telecalling/filters');
const { history } = require('../services/telecalling/timeline');
const events = require('../services/telecalling/events');
const CallEvent = require('../models/TelecallingCallEvent');
const { Activity, CallLog } = require('../models/TelecallingWork');
const { asyncHandler, paginate, HttpError, escapeRegex, objectId, nn } = require('../utils/helpers');

const id = objectId('Invalid id');
const STATUSES = Lead.TELECALLING_STATUSES;

/* ------------------------------------------------------------------ leads */

router.get('/leads', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = applyFilters({ 'telecalling.status': { $exists: true } }, req.query);
  if (req.query.assignee) {
    filter['telecalling.assignee'] = req.query.assignee === 'unassigned' ? null : id.parse(req.query.assignee);
  }
  const [rows, total] = await Promise.all([
    Lead.find(filter).select('+telecalling +rejections +reassignments').sort({ 'telecalling.queuedAt': -1 }).skip(offset).limit(limit).populate(LEAD_POPULATE).lean(),
    Lead.countDocuments(filter),
  ]);
  res.json({ data: rows.map(shapeQueuedLead), meta: { page, limit, total } });
}));

/** A lead taken down by an administrator, e.g. someone who walked in or phoned. */
router.post('/leads', asyncHandler(async (req, res) => {
  const d = z.object({
    name: z.string().trim().min(2, 'Enter a name').max(120),
    phone: z.string().regex(/^[0-9]{10}$/, 'Enter a valid 10 digit mobile number'),
    email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
    message: z.string().trim().max(1500).optional(),
    consent: z.literal(true, { message: 'Confirm the customer agreed to be called' }),
  }).parse(req.body);
  const { lead, created } = await openLead({
    receiver: req.user._id, name: d.name, phone: d.phone, email: nn(d.email), message: nn(d.message),
    source: 'contact', consentAt: new Date(),
  }, { channel: 'admin' });
  if (!created) throw new HttpError(409, 'This number already has an open enquiry from the last 24 hours');
  await writeAudit(req, { action: 'telecalling_lead_create', reason: `lead ${lead._id}` });
  res.status(201).json({ data: { id: String(lead._id) } });
}));

router.get('/leads/:id/history', asyncHandler(async (req, res) => {
  const who = { path: 'from to', select: 'user', populate: { path: 'user', select: 'name' } };
  const rows = await TelecallingAssignment.find({ lead: id.parse(req.params.id) }).sort({ createdAt: -1, _id: -1 }).limit(100)
    .populate(who).populate('by', 'name').lean();
  res.json({
    data: rows.map((r) => ({
      id: String(r._id), method: r.method, from: r.from?.user?.name || null, to: r.to?.user?.name || null,
      by: r.by?.name || null, reason: r.reason || null, at: r.createdAt,
    })),
  });
}));

/** The whole story of one lead, in the queue or not. */
async function fullLead(value) {
  const lead = await Lead.findById(id.parse(value)).select('+telecalling +rejections +reassignments').lean();
  if (!lead?.telecalling) throw new HttpError(404, 'Lead not found');
  return lead;
}

router.get('/leads/:id/timeline', asyncHandler(async (req, res) => {
  const lead = await fullLead(req.params.id);
  res.json({
    data: {
      history: await history(lead),
      status: lead.telecalling.status,
      recipient_categories: recipients.categoriesFor(lead).map((key) => ({ key, label: recipients.LABEL[key] })),
    },
  });
}));

router.get('/leads/:id/recipients', asyncHandler(async (req, res) => {
  const lead = await fullLead(req.params.id);
  res.json({ data: await recipients.eligible(lead, String(req.query.category || ''), String(req.query.q || '').trim().slice(0, 80)) });
}));

/** An administrator may pass on any open lead, but not one the customer turned down. */
router.post('/leads/:id/reassign', asyncHandler(async (req, res) => {
  const d = z.object({ category: z.enum(['agent', 'owner', 'builder', 'service']), user_id: id, note: z.string().trim().max(500).optional() }).parse(req.body);
  const lead = await fullLead(req.params.id);
  const { status } = lead.telecalling;
  if (['not-interested', 'converted', 'lost'].includes(status)) throw new HttpError(409, `A ${status.replace('-', ' ')} lead is not reassigned`);
  const to = await recipients.reassign(lead._id, { category: d.category, userId: d.user_id, note: d.note }, req.user, {});
  await writeAudit(req, { targetUser: to.id, action: 'telecalling_lead_reassign', reason: `lead ${lead._id}` });
  res.json({ data: { status: 'reassigned', to } });
}));

router.get('/leads/:id/activity', asyncHandler(async (req, res) => {
  const rows = await Activity.find({ lead: id.parse(req.params.id) }).sort({ createdAt: -1, _id: -1 }).limit(100).populate('by', 'name').lean();
  res.json({ data: rows.map(shapeActivity) });
}));

/** Undoes a "converted" or "lost" that was set by mistake. */
router.post('/leads/:id/reopen', asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(500) }).parse(req.body);
  const lead = await Lead.findById(id.parse(req.params.id)).select('+telecalling').lean();
  if (!assignment.FINISHED.includes(lead?.telecalling?.status)) throw new HttpError(409, 'Only a converted, lost or reassigned lead can be reopened');
  const status = lead.telecalling.assignee ? 'assigned' : 'new';
  await Lead.updateOne({ _id: lead._id }, { 'telecalling.status': status });
  await Activity.create({ lead: lead._id, by: req.user._id, type: 'status', text: `Reopened: ${reason}`, from: lead.telecalling.status, to: status });
  await writeAudit(req, { action: 'telecalling_lead_reopen', previousStatus: lead.telecalling.status, newStatus: status, reason: `lead ${lead._id}: ${reason}` });
  res.json({ data: { status } });
}));

/* ------------------------------------------------------------------ calls */

const withWho = (query) => query.populate('lead', 'name phone')
  .populate({ path: 'employee', select: 'user', populate: { path: 'user', select: 'name' } });
const shapeTeamCall = (c) => ({ ...shapeCall(c), telecaller: c.employee?.user?.name || null });

router.get('/leads/:id/calls', asyncHandler(async (req, res) => {
  const rows = await withWho(CallLog.find({ lead: id.parse(req.params.id) }).sort({ calledAt: -1 }).limit(100)).lean();
  res.json({ data: rows.map(shapeTeamCall) });
}));

/** Calls from the phone system that match no lead: for example a new caller. */
router.get('/calls/unmatched', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { lead: null, providerKey: { $ne: null } };
  const [rows, total] = await Promise.all([
    withWho(CallLog.find(filter).sort({ calledAt: -1 }).skip(offset).limit(limit)).lean(),
    CallLog.countDocuments(filter),
  ]);
  res.json({ data: rows.map(shapeTeamCall), meta: { page, limit, total } });
}));

/** A short-lived link to a recording. Every time one is given out is audited. */
router.post('/calls/:id/recording', asyncHandler(async (req, res) => {
  const { call, url, expiresAt } = await calls.recordingLink(id.parse(req.params.id));
  await writeAudit(req, { action: 'telecalling_recording_access', reason: `call ${call._id}${call.lead ? `, lead ${call.lead}` : ''}` });
  res.json({ data: { url, expires_at: expiresAt } });
}));

/* ------------------------------------------------------------ call events */

router.get('/call-events', asyncHandler(async (req, res) => {
  const state = req.query.state || 'dead';
  if (!CallEvent.STATES.includes(state)) throw new HttpError(400, 'Invalid state');
  const { page, limit, offset } = paginate(req.query);
  const [rows, total] = await Promise.all([
    CallEvent.find({ state }).sort({ createdAt: -1 }).skip(offset).limit(limit).select('event state attempts lastError createdAt').lean(),
    CallEvent.countDocuments({ state }),
  ]);
  res.json({
    data: rows.map((e) => ({ id: String(e._id), event: e.event, state: e.state, attempts: e.attempts, error: e.lastError || null, received_at: e.createdAt })),
    meta: { page, limit, total },
  });
}));

router.post('/call-events/:id/retry', asyncHandler(async (req, res) => {
  const eventId = id.parse(req.params.id);
  const r = await CallEvent.updateOne({ _id: eventId, state: { $in: ['dead', 'failed'] } }, { state: 'received', attempts: 0, nextAttemptAt: new Date() });
  if (!r.matchedCount) throw new HttpError(409, 'Only a failed event can be tried again');
  await events.processEvent(eventId);
  const after = await CallEvent.findById(eventId).select('state').lean();
  res.json({ data: { state: after.state } });
}));

/* ------------------------------------------------------------- assignment */

router.post('/assignments', asyncHandler(async (req, res) => {
  const d = z.object({
    lead_ids: z.array(id).min(1, 'Choose at least one lead').max(100),
    employee_id: id.nullable(),
    reason: z.string().trim().max(500).optional(),
  }).parse(req.body);
  let to = null;
  if (d.employee_id) {
    to = await TelecallingEmployee.findOne({ _id: d.employee_id, employmentStatus: 'active' }).lean();
    if (!to) throw new HttpError(422, 'Leads can only be given to an active telecaller');
  }
  let changed = 0;
  const skipped = [];
  for (const leadId of new Set(d.lead_ids)) {
    try {
      if (await assignment.setAssignee(leadId, to, { method: to ? 'manual' : 'released', by: req.user._id, reason: d.reason })) changed += 1;
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      skipped.push({ id: leadId, message: e.message });
    }
  }
  if (changed) {
    if (to) await assignment.tellAssignee(to, changed);
    await writeAudit(req, {
      targetUser: to?.user, action: to ? 'telecalling_assign' : 'telecalling_unassign',
      reason: [`${changed} lead(s)`, d.reason].filter(Boolean).join(': '),
    });
  }
  res.json({ data: { changed, skipped } });
}));

router.post('/assignments/auto', asyncHandler(async (req, res) => {
  const result = await assignment.roundRobin({ by: req.user._id });
  if (result.assigned) await writeAudit(req, { action: 'telecalling_auto_assign', reason: `${result.assigned} lead(s)` });
  res.json({ data: result });
}));

router.get('/settings', asyncHandler(async (_req, res) => {
  res.json({ data: { auto_assign: (await assignment.settings()).autoAssign } });
}));

router.put('/settings', asyncHandler(async (req, res) => {
  const { auto_assign } = z.object({ auto_assign: z.boolean() }).parse(req.body);
  await assignment.settings();
  await TelecallingSettings.updateOne({ key: 'default' }, { autoAssign: auto_assign });
  await writeAudit(req, { action: 'telecalling_settings', newStatus: auto_assign ? 'automatic' : 'manual' });
  // switching it on deals with what is already waiting
  if (auto_assign) await assignment.roundRobin({ by: req.user._id });
  res.json({ data: { auto_assign } });
}));

/* --------------------------------------------------- RNI-managed listings */

const LISTINGS = {
  property: { Model: Property, title: 'title', owner: 'user', fields: 'title locality city status' },
  project: { Model: Project, title: 'name', owner: 'builder', fields: 'name locality city status' },
};
const listingType = (value) => {
  if (!Object.hasOwn(LISTINGS, value)) throw new HttpError(400, 'Type must be property or project');
  return LISTINGS[value];
};
const shapeListing = (kind) => (doc) => ({
  id: String(doc._id), title: doc[kind.title], place: [doc.locality, doc.city].filter(Boolean).join(', '), status: doc.status,
  owner_name: doc[kind.owner]?.name || null, rni_managed: !!doc.rniManaged,
});

router.get('/listings', asyncHandler(async (req, res) => {
  const kind = listingType(req.query.type || 'property');
  const { page, limit, offset } = paginate(req.query);
  const clauses = [];
  if (req.query.managed === '1') clauses.push({ rniManaged: true });
  if (req.query.q) {
    const q = new RegExp(escapeRegex(String(req.query.q).trim()), 'i');
    const owners = await User.find({ name: q }).distinct('_id');
    clauses.push({ $or: [{ [kind.title]: q }, { locality: q }, { city: q }, { [kind.owner]: { $in: owners } }] });
  }
  const filter = clauses.length ? { $and: clauses } : {};
  const [rows, total] = await Promise.all([
    kind.Model.find(filter).select(`${kind.fields} ${kind.owner} +rniManaged`).sort({ createdAt: -1 }).skip(offset).limit(limit)
      .populate(kind.owner, 'name').lean(),
    kind.Model.countDocuments(filter),
  ]);
  res.json({ data: rows.map(shapeListing(kind)), meta: { page, limit, total } });
}));

router.put('/listings/:type/:id', asyncHandler(async (req, res) => {
  const kind = listingType(req.params.type);
  const { rni_managed } = z.object({ rni_managed: z.boolean() }).parse(req.body);
  const doc = await kind.Model.findByIdAndUpdate(
    id.parse(req.params.id), { $set: { rniManaged: rni_managed } }, { new: true, timestamps: false }
  ).select(`${kind.fields} ${kind.owner} +rniManaged`).populate(kind.owner, 'name').lean();
  if (!doc) throw new HttpError(404, 'Listing not found');
  await writeAudit(req, {
    targetUser: doc[kind.owner]?._id, action: 'telecalling_listing',
    newStatus: rni_managed ? 'rni-managed' : 'not rni-managed', reason: doc[kind.title],
    ...(req.params.type === 'project' ? { project: doc._id } : {}),
  });
  res.json({ data: shapeListing(kind)(doc) });
}));

module.exports = router;
