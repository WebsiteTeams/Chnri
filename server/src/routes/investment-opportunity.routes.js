// Investment opportunities: the public marketplace, and a provider's own
// listings (images, documents, submitting for review, pausing, closing).
// Mounted at /api/investments/opportunities, ahead of the signed-in-only
// investments router.
const crypto = require('crypto');
const router = require('express').Router();
const slugify = require('slugify');
const { z } = require('zod');
const User = require('../models/User');
const { InvestmentOpportunity, InvestmentDocument, DOC_KINDS, MODELS, PROPERTY_CATEGORIES, PROJECT_STATUSES } = require('../models/Investment');
const core = require('../services/investment/core');
const opp = require('../services/investment/opportunity');
const docs = require('../services/investment/documents');
const { MoneyError } = require('../services/investment/money');
const engine = require('../services/investment/engine');
const microsite = require('../services/investment/microsite/service');
const store = require('../utils/fileStore');
const { assertSignature } = require('../utils/fileSignature');
const { notify } = require('../services/notify');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { investmentLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError, objectId, escapeRegex } = require('../utils/helpers');

const id = objectId('Invalid id');
const MAX_DRAFTS = 50;
const MAX_IMAGES = 12;
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const paged = (data, total, { page, limit }) => ({ data, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
const parse = (schema, body) => {
  const r = schema.safeParse(body);
  if (!r.success) { const i = r.error.issues[0]; throw new HttpError(400, `${i.path.join('.') || 'Request'}: ${i.message}`); }
  return r.data;
};
const guarded = (fn) => asyncHandler(async (req, res, next) => {
  try { return await fn(req, res, next); } catch (e) { if (e instanceof MoneyError) throw new HttpError(400, e.message); throw e; }
});

const PUBLIC_SORT = {
  recent: { publishedAt: -1 }, investment_required: { totalInvestmentPaise: -1 }, project_value: { totalProjectValuePaise: -1 }, closing_date: { closingDate: 1 },
};
const PROVIDER_FIELDS = 'name companyName role isVerified';

// the provider's own routes come first, so /mine is never taken for an opportunity's slug
router.use('/mine', (req, res, next) => mine(req, res, next));

/* ------------------------------------------------------------- public */
router.get('/', asyncHandler(async (req, res) => {
  const q = req.query;
  const filter = { status: 'published', adminHold: false };
  if (q.city) filter.city = new RegExp(`^${escapeRegex(String(q.city).slice(0, 80))}$`, 'i');
  if (q.category) { if (!PROPERTY_CATEGORIES.includes(q.category)) throw new HttpError(400, 'Unknown category'); filter.category = q.category; }
  if (q.model) { if (!MODELS.includes(q.model)) throw new HttpError(400, 'Unknown investment model'); filter['terms.model'] = q.model; }
  if (q.projectStatus) { if (!PROJECT_STATUSES.includes(q.projectStatus)) throw new HttpError(400, 'Unknown project status'); filter.projectStatus = q.projectStatus; }
  if (q.maxDuration) filter.durationMonths = { $lte: Math.min(600, Math.max(1, parseInt(q.maxDuration, 10) || 600)) };
  // "I can invest X": the listing's own minimum is at or below X, and X is within its maximum
  if (q.amountPaise) {
    const a = Number(q.amountPaise);
    if (!Number.isSafeInteger(a) || a < 0) throw new HttpError(400, 'Invalid amount');
    filter.minInvestmentPaise = { $lte: a }; filter.maxInvestmentPaise = { $gte: a };
  }
  if (q.q) { const rx = new RegExp(escapeRegex(String(q.q).slice(0, 80)), 'i'); filter.$or = [{ title: rx }, { projectName: rx }, { city: rx }, { locality: rx }]; }
  // listings of a provider whose investment role is no longer approved are not shown
  const { InvestmentProfile } = require('../models/Investment');
  const approved = await InvestmentProfile.find({ 'roles.provider.status': 'approved' }).distinct('user');
  filter.provider = { $in: approved };
  const p = paginate(q);
  const sort = PUBLIC_SORT[q.sort] || PUBLIC_SORT.recent;
  const [rows, total] = await Promise.all([
    InvestmentOpportunity.find(filter).sort(sort).skip(p.offset).limit(p.limit).populate('provider', PROVIDER_FIELDS).lean(),
    InvestmentOpportunity.countDocuments(filter),
  ]);
  res.json(paged(rows.map((o) => {
    const s = opp.shapePublic(o, req);
    // cards need less than the full page
    return { id: s.id, slug: s.slug, title: s.title, projectName: s.projectName, category: s.category, city: s.city, locality: s.locality,
      image: s.images[0] || null, provider: s.provider && { name: s.provider.name, companyName: s.provider.companyName, verified: s.provider.verified },
      totalProjectValuePaise: s.totalProjectValuePaise, totalInvestmentPaise: s.totalInvestmentPaise, minInvestmentPaise: s.minInvestmentPaise,
      model: s.terms?.model, durationMonths: s.durationMonths, projectStatus: s.projectStatus, closingDate: s.closingDate, status: s.status };
  }), total, p));
}));

const visibleToInvestor = async (user) => (user ? (await core.profileFor(user._id))?.roles?.investor?.status === 'approved' : false);

async function findPublished(param) {
  const where = /^[0-9a-f]{24}$/i.test(param) ? { _id: param } : { slug: String(param).slice(0, 220) };
  const o = await InvestmentOpportunity.findOne({ ...where, status: 'published', adminHold: false }).populate('provider', PROVIDER_FIELDS).lean();
  if (!o) throw new HttpError(404, 'Opportunity not found');
  const prof = await core.profileFor(o.provider._id);
  if (prof?.roles?.provider?.status !== 'approved') throw new HttpError(404, 'Opportunity not found');
  return o;
}

router.get('/:idOrSlug', optionalAuth, asyncHandler(async (req, res) => {
  const o = await findPublished(req.params.idOrSlug);
  const all = await InvestmentDocument.find({ opportunity: o._id, scope: 'opportunity' }).select('kind label visibility status createdAt originalName mimeType sizeBytes').lean();
  const counts = {};
  for (const d of all) counts[d.kind] = (counts[d.kind] || 0) + 1;
  // only an approved investor sees which papers exist, and only those the provider shared and an admin verified
  const investor = await visibleToInvestor(req.user);
  const shared = investor ? all.filter((d) => d.visibility === 'investors' && d.status === 'verified').map((d) => docs.shape(d)) : [];
  // the published microsite (presentation only); null means the standard page. Amounts and terms stay in the fields above.
  res.json({ data: opp.shapePublic(o, req, { documentCounts: counts, documents: shared, canSeeDocuments: investor, microsite: await microsite.publicView(o) }) });
}));

// Illustration from the listing's OWN proposed terms — the page supplies amounts, never rates or terms.
const publicCalc = z.object({
  amountPaise: z.number().int().min(1).max(1e13).optional(),
  revenuePaise: z.number().int().min(0).max(1e13).optional(),
  costsPaise: z.number().int().min(0).max(1e13).optional(),
}).strict();
router.post('/:idOrSlug/calculate', investmentLimit.calc, asyncHandler(async (req, res) => {
  const o = await findPublished(req.params.idOrSlug);
  const b = parse(publicCalc, req.body || {});
  const t = o.terms || {};
  const settings = await core.getSettings();
  if (t.model === 'fixed_return' && !settings.flags?.fixedReturnListings) throw new HttpError(403, 'Fixed-return arrangements are not enabled on RNI');
  let input;
  if (t.model === 'fixed_return') {
    if (b.amountPaise === undefined) throw new HttpError(400, 'Enter the amount you are thinking of investing');
    input = { principalPaise: b.amountPaise, ratePercent: t.ratePercent, period: t.period, durationMonths: o.durationMonths, method: 'simple' };
  } else {
    if (b.revenuePaise === undefined) throw new HttpError(400, 'Enter an eligible project revenue to illustrate with');
    input = { eligibleRevenuePaise: b.revenuePaise, sharePercent: t.sharePercent };
    if (t.model === 'net_profit_sharing' && b.costsPaise) input.eligibleCosts = [{ label: 'Eligible project costs', amountPaise: b.costsPaise }];
  }
  try {
    res.json({ data: { ...engine.calculate(t.model, input), illustrative: true, notice: 'An illustration using the proposed terms and the figures you entered. It is not a forecast, a guaranteed return or an offer. Actual amounts follow the signed agreement and how the project performs.' } });
  } catch (e) {
    if (e instanceof MoneyError) throw new HttpError(400, e.message);
    throw e;
  }
}));

router.get('/:idOrSlug/documents/:docId/file', requireAuth, asyncHandler(async (req, res) => {
  const o = await findPublished(req.params.idOrSlug);
  if (!(await visibleToInvestor(req.user))) throw new HttpError(403, 'Documents are shown to approved investors only');
  const doc = await InvestmentDocument.findOne({ _id: id.parse(req.params.docId), opportunity: o._id, scope: 'opportunity', visibility: 'investors', status: 'verified' }).lean();
  if (!doc) throw new HttpError(404, 'Document not found');
  await docs.open(req, res, doc, o.provider._id);
}));

/* ---------------------------------------------------------- provider */
const mine = require('express').Router();
mine.use(requireAuth, core.requireInvestmentRole('provider'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// the caller's own opportunity, or 404: other providers' records are not revealed
const load = asyncHandler(async (req, _res, next) => {
  const o = await InvestmentOpportunity.findOne({ _id: id.parse(req.params.id), provider: req.user._id });
  if (!o) throw new HttpError(404, 'Opportunity not found');
  req.opp = o;
  next();
});
const EDITABLE = ['draft', 'rejected'];
const needEditable = (req, _res, next) => (EDITABLE.includes(req.opp.status) ? next() : next(new HttpError(409, 'This opportunity is with RNI or live. Withdraw it, or ask RNI, before changing it.')));

const makeSlug = (o) => `${slugify(o.title || o.projectName || 'opportunity', { lower: true, strict: true }).slice(0, 80) || 'opportunity'}-${crypto.randomBytes(4).toString('hex')}`;
const mineShape = async (req, o) => {
  const documents = await InvestmentDocument.find({ opportunity: o._id, scope: 'opportunity' }).sort({ createdAt: -1 }).lean();
  return opp.shapeOwner(o.toObject ? o.toObject() : o, req, { documents: documents.map((d) => docs.shape(d, { reviewer: true })) });
};

mine.get('/', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = { provider: req.user._id };
  if (req.query.status) filter.status = String(req.query.status);
  const [rows, total] = await Promise.all([
    InvestmentOpportunity.find(filter).sort({ updatedAt: -1 }).skip(p.offset).limit(p.limit).lean(),
    InvestmentOpportunity.countDocuments(filter),
  ]);
  res.json(paged(rows.map((o) => opp.shapeOwner(o, req)), total, p));
}));

mine.post('/', investmentLimit.apply, guarded(async (req, res) => {
  const body = parse(opp.draftInput, req.body);
  if (!body.title && !body.projectName) throw new HttpError(400, 'Give the opportunity a title or project name');
  if ((await InvestmentOpportunity.countDocuments({ provider: req.user._id, status: 'draft' })) >= MAX_DRAFTS) throw new HttpError(409, 'You have too many drafts. Delete or submit some first.');
  const fields = opp.toFields(body);
  const o = await InvestmentOpportunity.create({ ...fields, slug: makeSlug(fields), provider: req.user._id, status: 'draft' });
  await core.audit(req.user, { action: 'opportunity_created', entityType: 'InvestmentOpportunity', entityId: o._id, subject: req.user._id });
  res.status(201).json({ data: await mineShape(req, o) });
}));

mine.get('/:id', load, asyncHandler(async (req, res) => res.json({ data: await mineShape(req, req.opp) })));

mine.put('/:id', investmentLimit.apply, load, needEditable, guarded(async (req, res) => {
  const o = req.opp;
  const fields = opp.toFields(parse(opp.draftInput, req.body));
  const termsBefore = JSON.stringify(o.terms?.toObject?.() ?? null);
  o.set(fields);
  if (fields.terms) o.set('terms', fields.terms); // replace, so fields of a previous model do not linger
  if (o.status === 'rejected' && JSON.stringify(o.terms?.toObject?.() ?? null) !== termsBefore) {
    o.termsVersion += 1;
    o.termsHistory.push({ version: o.termsVersion, terms: o.terms.toObject(), by: req.user._id, at: new Date() });
  }
  await o.save();
  await core.audit(req.user, { action: 'opportunity_edited', entityType: 'InvestmentOpportunity', entityId: o._id, subject: req.user._id, changes: Object.keys(fields) });
  res.json({ data: await mineShape(req, o) });
}));

mine.delete('/:id', load, asyncHandler(async (req, res) => {
  if (req.opp.status !== 'draft') throw new HttpError(409, 'Only drafts can be deleted');
  const files = await InvestmentDocument.find({ opportunity: req.opp._id, scope: 'opportunity' });
  for (const d of files) await docs.remove(d);
  await Promise.allSettled(req.opp.images.map((n) => store.remove(store.PUBLIC_IMAGES, n)));
  await microsite.removeFor(req.opp._id);
  await req.opp.deleteOne();
  await core.audit(req.user, { action: 'opportunity_deleted', entityType: 'InvestmentOpportunity', entityId: req.opp._id, subject: req.user._id });
  res.json({ message: 'Draft deleted' });
}));

mine.post('/:id/action', investmentLimit.apply, load, guarded(async (req, res) => {
  const { action } = parse(z.object({ action: z.enum(Object.keys(opp.PROVIDER_ACTIONS)) }).strict(), req.body);
  const rule = opp.PROVIDER_ACTIONS[action];
  const o = req.opp;
  if (!rule.from.includes(o.status)) throw new HttpError(409, `This opportunity is ${o.status.replace('_', ' ')}; it cannot be ${action === 'submit' ? 'submitted' : `${action}d`} now`);
  if (rule.notHeld && o.adminHold) throw new HttpError(403, 'RNI has paused this opportunity. Contact support.');
  const from = o.status;
  if (action === 'submit') {
    const settings = await core.getSettings();
    const documentCount = await InvestmentDocument.countDocuments({ opportunity: o._id, scope: 'opportunity', kind: { $in: ['ownership', 'land'] } });
    const missing = opp.problems(o, { documentCount, fixedReturnAllowed: !!settings.flags?.fixedReturnListings });
    if (missing.length) return res.status(422).json({ message: 'Complete these before submitting', missing });
    if (!o.termsHistory.length) o.termsHistory.push({ version: o.termsVersion, terms: o.terms.toObject(), by: req.user._id, at: new Date() });
    o.submittedAt = new Date(); o.reviewNote = null;
  }
  if (action === 'publish') o.publishedAt = o.publishedAt || new Date();
  o.status = rule.to;
  o.history.push({ from, to: rule.to, by: req.user._id, at: new Date() });
  // the status check is in the write, so a double click or a parallel admin decision cannot both win
  const saved = await InvestmentOpportunity.findOneAndUpdate({ _id: o._id, status: from }, { $set: { status: o.status, history: o.history, submittedAt: o.submittedAt, reviewNote: o.reviewNote, publishedAt: o.publishedAt, termsHistory: o.termsHistory } }, { new: true });
  if (!saved) throw new HttpError(409, 'The status changed while you were doing that. Reload and try again.');
  await core.audit(req.user, { action: `opportunity_${action}`, entityType: 'InvestmentOpportunity', entityId: o._id, subject: req.user._id, from, to: rule.to });
  if (action === 'submit') {
    const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
    await Promise.all(admins.map((a) => notify({ user_id: a._id, kind: 'investment', title: 'Investment opportunity submitted', body: o.title || o.projectName, link: '/dashboard/admin/investments' }).catch(() => {})));
  }
  res.json({ data: await mineShape(req, saved) });
}));

// images: public, shown on the listing once it is published
mine.post('/:id/images', investmentLimit.upload, load, needEditable, docs.uploadImage, asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose an image');
  if (req.opp.images.length >= MAX_IMAGES) throw new HttpError(409, `At most ${MAX_IMAGES} images`);
  const type = assertSignature(req.file.buffer, req.file.mimetype, Object.keys(IMAGE_TYPES));
  const name = `inv-${Date.now()}-${crypto.randomBytes(10).toString('hex')}${IMAGE_TYPES[type]}`;
  await store.put(store.PUBLIC_IMAGES, name, req.file.buffer, type);
  await InvestmentOpportunity.updateOne({ _id: req.opp._id }, { $push: { images: name } });
  res.status(201).json({ data: await mineShape(req, await InvestmentOpportunity.findById(req.opp._id)) });
}));

mine.delete('/:id/images/:name', load, needEditable, asyncHandler(async (req, res) => {
  const name = String(req.params.name);
  if (!req.opp.images.includes(name)) throw new HttpError(404, 'Image not found');
  await InvestmentOpportunity.updateOne({ _id: req.opp._id }, { $pull: { images: name } });
  await store.remove(store.PUBLIC_IMAGES, name).catch(() => {});
  res.json({ data: await mineShape(req, await InvestmentOpportunity.findById(req.opp._id)) });
}));

// documents: encrypted, never public
const docBody = z.object({ kind: z.enum(DOC_KINDS), label: z.string().trim().max(120).optional(), visibility: z.enum(['private', 'investors']).optional() }).strict();
mine.post('/:id/documents', investmentLimit.upload, load, docs.uploadOne, guarded(async (req, res) => {
  if (req.opp.status === 'closed') throw new HttpError(409, 'This opportunity is closed');
  const body = parse(docBody, req.body);
  if ((await InvestmentDocument.countDocuments({ opportunity: req.opp._id, scope: 'opportunity' })) >= docs.MAX_DOCS_PER_OPPORTUNITY) throw new HttpError(409, 'Too many documents on this opportunity');
  const d = await docs.create(req.file, { scope: 'opportunity', opportunity: req.opp._id, owner: req.user._id, ...body });
  await core.audit(req.user, { action: 'opportunity_document_uploaded', entityType: 'InvestmentOpportunity', entityId: req.opp._id, subject: req.user._id, reason: body.kind });
  res.status(201).json({ data: docs.shape(d.toObject(), { reviewer: true }) });
}));

const docOf = async (req) => {
  const d = await InvestmentDocument.findOne({ _id: id.parse(req.params.docId), opportunity: req.opp._id, scope: 'opportunity' });
  if (!d) throw new HttpError(404, 'Document not found');
  return d;
};
mine.get('/:id/documents/:docId/file', load, asyncHandler(async (req, res) => docs.open(req, res, await docOf(req), req.user._id)));
mine.delete('/:id/documents/:docId', load, asyncHandler(async (req, res) => {
  const d = await docOf(req);
  if (d.status === 'verified' && !EDITABLE.includes(req.opp.status)) throw new HttpError(409, 'A verified document cannot be removed from a live opportunity. Upload a newer copy.');
  await docs.remove(d);
  res.json({ message: 'Document removed' });
}));

module.exports = router;
