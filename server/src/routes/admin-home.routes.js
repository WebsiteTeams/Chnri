// Home page curation, administrator only. Mounted inside admin.routes.js, which
// has already required a signed-in staff member.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User'); // eslint-disable-line no-unused-vars -- registered for populate
const HomeBanner = require('../models/HomeBanner');
const { requireRole } = require('../middleware/auth');
const { writeAudit } = require('../services/audit');
const { SECTIONS, isEligible, orderOf } = require('../services/homeSections');
const { asyncHandler, HttpError, escapeRegex } = require('../utils/helpers');

const admin = requireRole('admin');

function sectionOf(key) {
  if (!Object.hasOwn(SECTIONS, key)) throw new HttpError(404, 'Unknown home page section');
  return SECTIONS[key];
}

const find = (s, filter) => s.Model.find(filter)
  .select(`${s.name} slug city locality coverImage ${s.owner} ${Object.keys(s.eligible).join(' ')}`)
  .populate({ path: s.owner, select: 'name companyName' });

const row = (s, d) => ({
  id: String(d._id), name: d[s.name], slug: d.slug, city: d.city, locality: d.locality, coverImage: d.coverImage,
  ownerName: d[s.owner]?.companyName || d[s.owner]?.name || null,
});

/** GET /home-page — what is chosen for each section, and what visitors see. */
router.get('/home-page', admin, asyncHandler(async (_req, res) => {
  const entries = await Promise.all(Object.entries(SECTIONS).map(async ([key, s]) => {
    const rows = await find(s, { [s.flag]: true }).sort(orderOf(s)).lean();
    let shown = 0;
    const items = rows.map((d) => {
      const eligible = isEligible(s, d);
      const onHome = eligible && shown < s.limit;
      if (onHome) shown += 1;
      return { ...row(s, d), onHome, hiddenReason: onHome ? null : eligible ? `Only the first ${s.limit} are shown` : 'Not public at the moment' };
    });
    return [key, { limit: s.limit, items }];
  }));
  res.json({ data: Object.fromEntries(entries) });
}));

/** GET /home-page/:section/candidates?q= — public records not yet chosen. */
router.get('/home-page/:section/candidates', admin, asyncHandler(async (req, res) => {
  const s = sectionOf(req.params.section);
  const filter = { ...s.eligible, [s.flag]: { $ne: true } };
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ [s.name]: re }, { city: re }, { locality: re }];
  }
  const rows = await find(s, filter).sort({ createdAt: -1, _id: 1 }).limit(12).lean();
  res.json({ data: rows.map((d) => row(s, d)) });
}));

/** PUT /home-page/:section/:id { show } — adding again moves a record to the front. */
router.put('/home-page/:section/:id', admin, asyncHandler(async (req, res) => {
  const s = sectionOf(req.params.section);
  const { show } = z.object({ show: z.boolean() }).parse(req.body);
  const doc = await s.Model.findById(req.params.id).select(`${s.name} ${s.owner} ${Object.keys(s.eligible).join(' ')}`).lean();
  if (!doc) throw new HttpError(404, 'Not found');
  if (show && !isEligible(s, doc)) throw new HttpError(409, s.notEligible);
  // curating the home page is not an edit of the record: "last updated" stays
  await s.Model.updateOne({ _id: doc._id },
    show ? { [s.flag]: true, [s.at]: new Date() } : { [s.flag]: false, $unset: { [s.at]: 1 } },
    { timestamps: false });
  await writeAudit(req, { targetUser: doc[s.owner], action: `home_${req.params.section.replace('-', '_')}`, newStatus: String(show), reason: `"${doc[s.name]}"` });
  res.json({ message: show ? 'Added to the home page' : 'Removed from the home page' });
}));

/* ------------------------------------------------------------ hero banner */
const MAX_BANNERS = 8;
const bannerRow = (b) => ({ id: String(b._id), image: b.image, active: b.active });
const webAddress = z.string().trim().max(1000).url().refine((v) => /^https?:\/\//i.test(v), 'Use an http or https address');

async function banner(id) {
  const found = /^[0-9a-fA-F]{24}$/.test(id) ? await HomeBanner.findById(id) : null;
  if (!found) throw new HttpError(404, 'Not found');
  return found;
}

router.get('/home-banners', admin, asyncHandler(async (_req, res) => {
  const rows = await HomeBanner.find().sort({ position: 1, createdAt: 1 }).lean();
  res.json({ data: rows.map(bannerRow), limit: MAX_BANNERS });
}));

router.post('/home-banners', admin, asyncHandler(async (req, res) => {
  const { image } = z.object({ image: webAddress }).parse(req.body);
  if ((await HomeBanner.countDocuments()) >= MAX_BANNERS) throw new HttpError(409, `At most ${MAX_BANNERS} banner pictures`);
  const last = await HomeBanner.findOne().sort({ position: -1 }).lean();
  const created = await HomeBanner.create({ image, position: (last?.position ?? 0) + 1 });
  await writeAudit(req, { action: 'home_banner_add', reason: image });
  res.status(201).json({ data: bannerRow(created) });
}));

/** PUT /home-banners/order { ids } — the slideshow order, first to last. */
router.put('/home-banners/order', admin, asyncHandler(async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).max(MAX_BANNERS) }).parse(req.body);
  await Promise.all(ids.map((id, i) => HomeBanner.updateOne({ _id: id }, { position: i + 1 })));
  await writeAudit(req, { action: 'home_banner_order' });
  res.json({ message: 'Order saved' });
}));

router.patch('/home-banners/:id', admin, asyncHandler(async (req, res) => {
  const { active } = z.object({ active: z.boolean() }).parse(req.body);
  const found = await banner(req.params.id);
  found.active = active;
  await found.save();
  await writeAudit(req, { action: 'home_banner_show', newStatus: String(active), reason: found.image });
  res.json({ data: bannerRow(found) });
}));

router.delete('/home-banners/:id', admin, asyncHandler(async (req, res) => {
  const found = await banner(req.params.id);
  await found.deleteOne();
  await writeAudit(req, { action: 'home_banner_delete', reason: found.image });
  res.json({ message: 'Deleted' });
}));

module.exports = router;
