// A provider's page builder for an investment opportunity's microsite.
// Mounted at /api/investments/microsites. Provider-only: every record is looked
// up through the caller's own opportunity, so someone else's is "not found".
const router = require('express').Router();
const { z } = require('zod');
const { InvestmentOpportunity } = require('../models/Investment');
const { InvestmentMicrosite, InvestmentMicrositeVersion: Version } = require('../models/InvestmentMicrosite');
const core = require('../services/investment/core');
const svc = require('../services/investment/microsite/service');
const wf = require('../services/investment/microsite/workflow');
const cat = require('../services/investment/microsite/catalog');
const { requireAuth } = require('../middleware/auth');
const { investmentLimit } = require('../middleware/rateLimits');
const { asyncHandler, HttpError, objectId } = require('../utils/helpers');

const id = objectId('Invalid id');

router.use(requireAuth, core.requireInvestmentRole('provider'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const parse = (schema, body) => {
  const r = schema.safeParse(body);
  if (!r.success) { const i = r.error.issues[0]; throw new HttpError(400, `${i.path.join('.') || 'Request'}: ${i.message}`); }
  return r.data;
};

/** What the builder needs to draw its panels. Nothing in it is secret. */
router.get('/catalog', (_req, res) => {
  res.json({
    sections: cat.CANONICAL.map((type) => {
      const d = cat.SECTIONS[type];
      return { type, letter: d.letter, label: d.label, mandatory: !!d.mandatory, repeatable: !!d.repeatable, system: !!d.system, bound: d.bound, layouts: d.layouts };
    }),
    themes: Object.entries(cat.THEMES).map(([key, v]) => ({ key, ...v })),
    accents: Object.entries(cat.ACCENTS).map(([key, hex]) => ({ key, hex })),
    // what "reset this section" puts back
    defaults: Object.fromEntries(cat.TYPES.map((t) => [t, { content: cat.SECTIONS[t].content.parse({}), settings: cat.settingsSchema(t).parse({}) }])),
    starters: cat.STARTERS,
    typography: cat.TYPOGRAPHY,
    templates: Object.entries(cat.TEMPLATES).map(([key, v]) => ({ key, label: v.label, note: v.note })),
  });
});

// the caller's own opportunity, or 404
const loadOpp = asyncHandler(async (req, _res, next) => {
  const o = await InvestmentOpportunity.findOne({ _id: id.parse(req.params.oppId), provider: req.user._id });
  if (!o) throw new HttpError(404, 'Opportunity not found');
  req.opp = o;
  next();
});
// the caller's own microsite, or 404 (found through the opportunity's provider)
const loadMs = asyncHandler(async (req, _res, next) => {
  const ms = await InvestmentMicrosite.findOne({ _id: id.parse(req.params.id), provider: req.user._id });
  const opp = ms && await InvestmentOpportunity.findOne({ _id: ms.opportunity, provider: req.user._id });
  if (!ms || !opp) throw new HttpError(404, 'Microsite not found');
  req.ms = ms; req.opp = opp;
  next();
});

const withBound = (o) => ({
  // what the builder may offer to pick from; the terms themselves are never editable here
  images: o.images || [],
  title: o.title, projectName: o.projectName, model: o.terms?.model || null, status: o.status,
});

router.post('/opportunity/:oppId', investmentLimit.microsite, loadOpp, asyncHandler(async (req, res) => {
  const existed = await InvestmentMicrosite.exists({ opportunity: req.opp._id });
  const ms = await svc.ensureDraft(await svc.ensure(req.opp, req.user), req.opp, req.user);
  await svc.heal(ms, req.opp);
  if (!existed) await core.audit(req.user, { action: 'microsite_created', entityType: 'InvestmentMicrosite', entityId: ms._id, subject: req.user._id });
  const { InvestmentDocument } = require('../models/Investment');
  const docs = await InvestmentDocument.find({ opportunity: req.opp._id, scope: 'opportunity' }).select('label kind originalName').lean();
  res.status(existed ? 200 : 201).json({
    data: { ...(await svc.view(ms)), opportunity: withBound(req.opp), documents: docs.map((d) => ({ id: String(d._id), label: d.label || d.originalName || d.kind, kind: d.kind })) },
  });
}));

const draftBody = z.object({
  revision: z.number().int().min(0),
  sections: z.array(z.any()).optional(),
  design: z.record(z.string(), z.any()).optional(),
  template: z.string().max(40).optional(),
}).strict();

router.put('/:id/draft', investmentLimit.microsite, loadMs, asyncHandler(async (req, res) => {
  const b = parse(draftBody, req.body);
  const v = await svc.saveDraft(req.ms, req.opp, b);
  if (b.sections !== undefined || b.design !== undefined || b.template !== undefined) {
    // routine autosaves are not logged one by one; the version history carries them
    if (b.template !== undefined) await core.audit(req.user, { action: 'microsite_template_applied', entityType: 'InvestmentMicrosite', entityId: req.ms._id, subject: req.user._id, to: b.template });
  }
  res.json({ data: svc.shapeVersion(v, { full: true }) });
}));

// The draft exactly as visitors would see it, with the same live listing data around it. Provider only.
router.get('/:id/preview', loadMs, asyncHandler(async (req, res) => {
  const { shapePublic } = require('../services/investment/opportunity');
  const o = await InvestmentOpportunity.findById(req.opp._id).populate('provider', 'name companyName role isVerified').lean();
  const v = req.ms.draft ? await Version.findById(req.ms.draft).lean() : null;
  res.json({ data: { ...shapePublic(o, req, { documentCounts: {}, documents: [], canSeeDocuments: false, microsite: await svc.render(v, o) }), preview: true } });
}));

router.get('/:id/versions', loadMs, asyncHandler(async (req, res) => {
  res.json({ data: (await svc.history(req.ms)).map((v) => svc.shapeVersion(v)) });
}));

router.get('/:id/versions/:vid', loadMs, asyncHandler(async (req, res) => {
  const v = await Version.findOne({ _id: id.parse(req.params.vid), microsite: req.ms._id }).lean();
  if (!v) throw new HttpError(404, 'Version not found');
  res.json({ data: svc.shapeVersion(v, { full: true }) });
}));

router.post('/:id/versions/:vid/restore', investmentLimit.microsite, loadMs, asyncHandler(async (req, res) => {
  const b = parse(z.object({ replaceDraft: z.boolean().optional() }).strict(), req.body || {});
  const v = await svc.restore(req.ms, req.opp, id.parse(req.params.vid), b, req.user);
  await core.audit(req.user, { action: 'microsite_version_restored', entityType: 'InvestmentMicrosite', entityId: req.ms._id, subject: req.user._id, from: String(req.params.vid), to: String(v._id) });
  res.status(201).json({ data: svc.shapeVersion(v, { full: true }) });
}));

/* ------------------------------------------------------------- workflow */
// Everything here changes the state of a version; the service does it as one conditional update.
const submitBody = z.object({ note: z.string().trim().max(300).optional() }).strict();
router.post('/:id/submit', investmentLimit.microsite, loadMs, asyncHandler(async (req, res) => {
  const b = parse(submitBody, req.body || {});
  const v = await wf.submit(req.ms, req.opp, b, req.user);
  res.status(201).json({ data: svc.shapeVersion(v) });
}));

router.post('/:id/withdraw', investmentLimit.microsite, loadMs, asyncHandler(async (req, res) => {
  res.json({ data: svc.shapeVersion(await wf.withdraw(req.ms, req.user)) });
}));

router.post('/:id/versions/:vid/publish', investmentLimit.microsite, loadMs, asyncHandler(async (req, res) => {
  res.json({ data: svc.shapeVersion(await wf.publish(req.ms, req.opp, id.parse(req.params.vid), req.user)) });
}));

router.post('/:id/unpublish', investmentLimit.microsite, loadMs, asyncHandler(async (req, res) => {
  await wf.unpublish(req.ms, req.user);
  res.json({ message: 'The page is no longer published. Your listing shows the standard page.' });
}));

router.get('/:id/history', loadMs, asyncHandler(async (req, res) => {
  res.json({ data: await wf.history(req.ms) });
}));

module.exports = router;
