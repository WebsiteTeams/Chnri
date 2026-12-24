// Investor enquiries ("express interest") and the conversation that follows.
// Mounted at /api/investments/enquiries ahead of the signed-in investments router.
//   /mine      the investor's side
//   /received  the provider's side
// Each side loads only its own records; anyone else is told the enquiry does not exist.
const router = require('express').Router();
const { z } = require('zod');
const { InvestmentEnquiry, InvestmentOpportunity, InvestmentReferral, ENQUIRY_PREFERENCES, ENQUIRY_STATUSES, ENQUIRY_ENDED } = require('../models/Investment');
const core = require('../services/investment/core');
const E = require('../services/investment/enquiry');
const { isSafeUrl } = require('../utils/safeUrl');
const { notify } = require('../services/notify');
const { requireAuth } = require('../middleware/auth');
const { investmentLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError, objectId } = require('../utils/helpers');

const id = objectId('Invalid id');
const MAX_MESSAGES = 200;
const MAX_MEETINGS = 20;
const MAX_NOTES = 100;
const paged = (data, total, { page, limit }) => ({ data, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
const parse = (schema, body) => {
  const r = schema.safeParse(body);
  if (!r.success) { const i = r.error.issues[0]; throw new HttpError(400, `${i.path.join('.') || 'Request'}: ${i.message}`); }
  return r.data;
};
const label = (e) => `${e.enquiryId}`;
const investorLink = (e) => `/dashboard/investor/enquiries/${e._id}`;
const providerLink = (e) => `/dashboard/provider/investments/enquiries/${e._id}`;
const tell = (user_id, title, body, link) => notify({ user_id, kind: 'investment', title, body, link }).catch(() => {});

const POPULATE = [{ path: 'opportunity', select: 'slug title projectName city status terms minInvestmentPaise maxInvestmentPaise closingDate' }];

/* ============================================================ investor */
const mine = require('express').Router();
mine.use(requireAuth, core.requireInvestmentRole('investor'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const createBody = z.object({
  opportunityId: id,
  amountPaise: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  preference: z.enum(ENQUIRY_PREFERENCES).default('flexible'),
  durationMonths: z.number().int().min(1).max(600).optional(),
  message: z.string().trim().max(1500).optional(),
  shareContact: z.boolean(),
  understood: z.literal(true, { message: 'Confirm that you understand an enquiry is not an investment or a commitment' }),
}).strict();

mine.post('/', investmentLimit.enquiry, asyncHandler(async (req, res) => {
  const b = parse(createBody, req.body);
  const o = await InvestmentOpportunity.findOne({ _id: b.opportunityId, status: 'published', adminHold: false }).lean();
  if (!o) throw new HttpError(404, 'Opportunity not found');
  const providerProfile = await core.profileFor(o.provider);
  if (providerProfile?.roles?.provider?.status !== 'approved') throw new HttpError(404, 'Opportunity not found');
  if (String(o.provider) === String(req.user._id)) throw new HttpError(403, 'You cannot enquire about your own opportunity');
  if (b.amountPaise < o.minInvestmentPaise || b.amountPaise > o.maxInvestmentPaise) throw new HttpError(400, 'The amount must be between the minimum and maximum this opportunity accepts');
  if (o.closingDate && new Date(o.closingDate).getTime() + 24 * 3600 * 1000 < Date.now()) throw new HttpError(409, 'This opportunity has passed its closing date');
  if (await InvestmentEnquiry.exists({ investor: req.user._id, opportunity: o._id, active: true })) throw new HttpError(409, 'You already have an open enquiry for this opportunity');

  const settings = await core.getSettings();
  const now = new Date();
  let e;
  for (let attempt = 0; attempt < 4 && !e; attempt += 1) {
    try {
      e = await InvestmentEnquiry.create({
        enquiryId: E.newEnquiryId(), opportunity: o._id, investor: req.user._id, provider: o.provider, amountPaise: b.amountPaise, preference: b.preference,
        durationMonths: b.durationMonths, message: b.message, shareContact: b.shareContact, consentVersion: settings.consentVersion, consentAt: now,
        status: 'new', history: [{ from: null, to: 'new', by: req.user._id, byRole: 'investor', at: now }],
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      if (err.keyPattern?.enquiryId) continue; // the id collided: draw another
      throw new HttpError(409, 'You already have an open enquiry for this opportunity');
    }
  }
  if (!e) throw new HttpError(500, 'Could not create the enquiry. Please try again.');
  // a referral the investor accepted for this listing now has its enquiry
  await InvestmentReferral.updateOne({ investor: req.user._id, opportunity: o._id, status: 'accepted', enquiry: { $exists: false } }, { $set: { enquiry: e._id }, $push: { history: { event: 'enquiry_made', by: req.user._id, byRole: 'investor', at: new Date() } } }).catch(() => {});
  await core.audit(req.user, { action: 'enquiry_created', entityType: 'InvestmentEnquiry', entityId: e._id, subject: o.provider, to: 'new' });
  await tell(o.provider, `New investor enquiry ${label(e)}`, `${req.user.name} is interested in "${o.title || o.projectName}".`, providerLink(e));
  res.status(201).json({ data: { id: String(e._id), enquiryId: e.enquiryId, status: e.status, createdAt: e.createdAt } });
}));

const loadMine = asyncHandler(async (req, _res, next) => {
  const e = await InvestmentEnquiry.findOne({ _id: id.parse(req.params.id), investor: req.user._id }).populate(POPULATE).populate('provider', 'name companyName');
  if (!e) throw new HttpError(404, 'Enquiry not found');
  req.enq = e;
  next();
});
mine.get('/', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = { investor: req.user._id };
  if (req.query.status) { if (!ENQUIRY_STATUSES.includes(req.query.status)) throw new HttpError(400, 'Invalid status'); filter.status = req.query.status; }
  const [rows, total] = await Promise.all([
    InvestmentEnquiry.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate(POPULATE).populate('provider', 'name companyName').lean(),
    InvestmentEnquiry.countDocuments(filter),
  ]);
  res.json(paged(rows.map(E.shapeForInvestor), total, p));
}));
mine.get('/:id', loadMine, (req, res) => res.json({ data: E.shapeForInvestor(req.enq) }));

mine.post('/:id/cancel', investmentLimit.apply, loadMine, asyncHandler(async (req, res) => {
  if (!E.CAN_CANCEL(req.enq.status)) throw new HttpError(409, 'This enquiry can no longer be cancelled here');
  const note = z.object({ note: z.string().trim().max(300).optional() }).strict().parse(req.body || {}).note;
  const from = req.enq.status;
  const updated = await E.move(req.enq, 'cancelled', { user: req.user, role: 'investor', note });
  await core.audit(req.user, { action: 'enquiry_cancelled', entityType: 'InvestmentEnquiry', entityId: updated._id, subject: updated.provider, from, to: 'cancelled' });
  await tell(updated.provider, `Enquiry ${label(updated)} was cancelled`, note, providerLink(updated));
  res.json({ data: E.shapeForInvestor(await updated.populate([...POPULATE, { path: 'provider', select: 'name companyName' }])) });
}));

/* ============================================================ provider */
const received = require('express').Router();
received.use(requireAuth, core.requireInvestmentRole('provider'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const loadReceived = asyncHandler(async (req, _res, next) => {
  const e = await InvestmentEnquiry.findOne({ _id: id.parse(req.params.id), provider: req.user._id }).populate(POPULATE).populate('investor', 'name email phone');
  if (!e) throw new HttpError(404, 'Enquiry not found');
  req.enq = e;
  next();
});
const providerShape = async (e) => E.shapeForProvider(e, (await E.profilesOf([e.investor._id])).get(String(e.investor._id)));

received.get('/', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = { provider: req.user._id };
  if (req.query.status) { if (!ENQUIRY_STATUSES.includes(req.query.status)) throw new HttpError(400, 'Invalid status'); filter.status = req.query.status; }
  if (req.query.opportunity) filter.opportunity = id.parse(req.query.opportunity);
  const [rows, total] = await Promise.all([
    InvestmentEnquiry.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate(POPULATE).populate('investor', 'name email phone').lean(),
    InvestmentEnquiry.countDocuments(filter),
  ]);
  const profiles = await E.profilesOf(rows.map((r) => r.investor._id));
  res.json(paged(rows.map((r) => E.shapeForProvider(r, profiles.get(String(r.investor._id)))), total, p));
}));

received.get('/:id', loadReceived, asyncHandler(async (req, res) => {
  let e = req.enq;
  if (e.status === 'new') {
    // opening it is what makes it "viewed", and the investor is told once
    try { e = await (await E.move(e, 'viewed', { user: req.user, role: 'provider' })).populate([...POPULATE, { path: 'investor', select: 'name email phone' }]); e.viewedAt = new Date(); await InvestmentEnquiry.updateOne({ _id: e._id }, { $set: { viewedAt: e.viewedAt } }); await tell(e.investor._id, `Your enquiry ${label(e)} was viewed`, undefined, investorLink(e)); } catch (err) { if (err.status !== 409) throw err; }
  }
  res.json({ data: await providerShape(e) });
}));

received.post('/:id/status', investmentLimit.apply, loadReceived, asyncHandler(async (req, res) => {
  const { status, note } = parse(z.object({ status: z.enum(E.PROVIDER_TARGETS), note: z.string().trim().max(500).optional() }).strict(), req.body);
  const e = req.enq;
  if (ENQUIRY_ENDED.includes(e.status)) throw new HttpError(409, `This enquiry is ${e.status}; it cannot change now`);
  if (['agreement_signed', 'investment_confirmed'].includes(e.status) && status !== 'closed') throw new HttpError(409, 'This enquiry has progressed past what can be changed here');
  if (status === e.status) throw new HttpError(409, 'The enquiry already has that status');
  if (status === 'rejected' && !note) throw new HttpError(400, 'Give the investor a reason');
  const from = e.status;
  const updated = await E.move(e, status, { user: req.user, role: 'provider', note });
  await core.audit(req.user, { action: 'enquiry_status', entityType: 'InvestmentEnquiry', entityId: updated._id, subject: updated.investor, from, to: status, reason: note });
  await tell(updated.investor._id || updated.investor, `Enquiry ${label(updated)}: ${status.replace(/_/g, ' ')}`, note, investorLink(updated));
  res.json({ data: await providerShape(await updated.populate([...POPULATE, { path: 'investor', select: 'name email phone' }])) });
}));

received.post('/:id/notes', investmentLimit.apply, loadReceived, asyncHandler(async (req, res) => {
  const { text } = parse(z.object({ text: z.string().trim().min(1).max(1000) }).strict(), req.body);
  if (req.enq.notes.length >= MAX_NOTES) throw new HttpError(409, 'Too many notes on this enquiry');
  const updated = await InvestmentEnquiry.findOneAndUpdate({ _id: req.enq._id }, { $push: { notes: { by: req.user._id, text, at: new Date() } } }, { new: true }).populate(POPULATE).populate('investor', 'name email phone');
  res.status(201).json({ data: await providerShape(updated) });
}));

/* ===================================== shared: messages and meetings */
const messageBody = z.object({ text: z.string().trim().min(1).max(2000) }).strict();
const meetingBody = z.object({
  at: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date and time'),
  mode: z.enum(['in_person', 'video', 'phone']),
  where: z.string().trim().max(300).optional(),
  note: z.string().trim().max(500).optional(),
}).strict();

function shared(router, who) {
  const other = who === 'investor' ? 'provider' : 'investor';
  const reload = who === 'investor'
    ? async (e) => E.shapeForInvestor(await InvestmentEnquiry.findById(e._id).populate(POPULATE).populate('provider', 'name companyName'))
    : async (e) => providerShape(await InvestmentEnquiry.findById(e._id).populate(POPULATE).populate('investor', 'name email phone'));
  const recipient = (e) => (who === 'investor' ? e.provider._id || e.provider : e.investor._id || e.investor);
  const link = (e) => (who === 'investor' ? providerLink(e) : investorLink(e));
  const open = (e) => { if (ENQUIRY_ENDED.includes(e.status)) throw new HttpError(409, `This enquiry is ${e.status}`); };

  router.post('/:id/messages', investmentLimit.apply, who === 'investor' ? loadMine : loadReceived, asyncHandler(async (req, res) => {
    const { text } = parse(messageBody, req.body);
    open(req.enq);
    if (req.enq.messages.length >= MAX_MESSAGES) throw new HttpError(409, 'This conversation has reached its limit');
    await InvestmentEnquiry.updateOne({ _id: req.enq._id }, { $push: { messages: { by: req.user._id, from: who, text, at: new Date() } } });
    await tell(recipient(req.enq), `New message on enquiry ${label(req.enq)}`, text.slice(0, 120), link(req.enq));
    res.status(201).json({ data: await reload(req.enq) });
  }));

  router.post('/:id/meetings', investmentLimit.apply, who === 'investor' ? loadMine : loadReceived, asyncHandler(async (req, res) => {
    const b = parse(meetingBody, req.body);
    open(req.enq);
    const at = new Date(b.at);
    if (at.getTime() < Date.now() + 5 * 60 * 1000) throw new HttpError(400, 'Choose a time in the future');
    if (at.getTime() > Date.now() + 366 * 24 * 3600 * 1000) throw new HttpError(400, 'Choose a time within the next year');
    if (b.where && /^[a-z][a-z0-9+.-]*:/i.test(b.where) && !(isSafeUrl(b.where) && /^https:\/\//i.test(b.where))) throw new HttpError(400, 'A meeting link must start with https://');
    if (b.mode !== 'phone' && !b.where) throw new HttpError(400, b.mode === 'video' ? 'Add the meeting link' : 'Add the meeting address');
    if (req.enq.meetings.filter((m) => m.status !== 'cancelled').length >= MAX_MEETINGS) throw new HttpError(409, 'Too many meetings on this enquiry');
    // the provider fixes a time; an investor can only ask for one
    const status = who === 'provider' ? 'scheduled' : 'requested';
    const $set = {};
    if (status === 'scheduled' && ['new', 'viewed', 'contacted'].includes(req.enq.status)) $set.status = 'meeting_scheduled';
    const upd = { $push: { meetings: { requestedBy: req.user._id, requestedByRole: who, status, at, mode: b.mode, where: b.where, note: b.note } } };
    if ($set.status) { upd.$set = $set; upd.$push.history = { from: req.enq.status, to: $set.status, by: req.user._id, byRole: who, at: new Date() }; }
    const r = await InvestmentEnquiry.updateOne({ _id: req.enq._id, status: req.enq.status }, upd);
    if (!r.matchedCount) throw new HttpError(409, 'The enquiry changed while you were doing that. Reload and try again.');
    const when = at.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    await tell(recipient(req.enq), status === 'scheduled' ? `Meeting scheduled for ${label(req.enq)}` : `Meeting requested on ${label(req.enq)}`, `${when} (${b.mode.replace('_', ' ')})`, link(req.enq));
    await core.audit(req.user, { action: `meeting_${status}`, entityType: 'InvestmentEnquiry', entityId: req.enq._id, subject: recipient(req.enq) });
    res.status(201).json({ data: await reload(req.enq) });
  }));

  router.post('/:id/meetings/:mid/cancel', investmentLimit.apply, who === 'investor' ? loadMine : loadReceived, asyncHandler(async (req, res) => {
    const m = req.enq.meetings.id(id.parse(req.params.mid));
    if (!m || m.status === 'cancelled') throw new HttpError(404, 'Meeting not found');
    await InvestmentEnquiry.updateOne({ _id: req.enq._id, 'meetings._id': m._id }, { $set: { 'meetings.$.status': 'cancelled' } });
    await tell(recipient(req.enq), `A meeting on ${label(req.enq)} was cancelled`, undefined, link(req.enq));
    res.json({ data: await reload(req.enq) });
  }));
  return other;
}
shared(mine, 'investor');
shared(received, 'provider');

// only the provider can confirm a meeting the investor asked for
received.post('/:id/meetings/:mid/confirm', investmentLimit.apply, loadReceived, asyncHandler(async (req, res) => {
  const m = req.enq.meetings.id(id.parse(req.params.mid));
  if (!m || m.status !== 'requested') throw new HttpError(404, 'No such meeting request');
  const upd = { $set: { 'meetings.$.status': 'scheduled' } };
  if (['new', 'viewed', 'contacted'].includes(req.enq.status)) { upd.$set.status = 'meeting_scheduled'; upd.$push = { history: { from: req.enq.status, to: 'meeting_scheduled', by: req.user._id, byRole: 'provider', at: new Date() } }; }
  await InvestmentEnquiry.updateOne({ _id: req.enq._id, 'meetings._id': m._id, 'meetings.status': 'requested' }, upd);
  await tell(req.enq.investor._id, `Meeting confirmed for ${label(req.enq)}`, new Date(m.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }), investorLink(req.enq));
  res.json({ data: await providerShape(await InvestmentEnquiry.findById(req.enq._id).populate(POPULATE).populate('investor', 'name email phone')) });
}));

router.use('/mine', (req, res, next) => mine(req, res, next));
router.use('/received', (req, res, next) => received(req, res, next));
module.exports = router;
