const router = require('express').Router();
const { SECTIONS, orderOf } = require('../services/homeSections');
const { propertyCards } = require('../services/propertyCards');
const { asyncHandler, toSnakeCase, HttpError } = require('../utils/helpers');
const User = require('../models/User');
const HomeBanner = require('../models/HomeBanner');
const faira = require('../services/faira');
const { readDocument } = require('../utils/fileCrypto');
const { publicProfile } = require('../middleware/rateLimits');

// only what a project card draws: no land, survey or review details
const PROJECT_CARD = 'name slug projectType configuration minPrice maxPrice city locality coverImage status isFeatured isTrending totalUnits towers possessionOn reraNo';

async function projects(key) {
  const s = SECTIONS[key];
  const rows = await s.Model.find({ ...s.eligible, [s.flag]: true }).select(PROJECT_CARD).sort(orderOf(s)).limit(s.limit).lean();
  return rows.map(({ _id, ...p }) => toSnakeCase({ id: String(_id), ...p }));
}

async function eliteProperties() {
  const s = SECTIONS['elite-properties'];
  const rows = await s.Model.find({ ...s.eligible, [s.flag]: true })
    .populate({ path: 'user', select: 'name role companyName avatarUrl isVerified' })
    .sort(orderOf(s)).limit(s.limit).lean();
  return propertyCards(rows);
}

/** GET /banners — the hero slideshow. */
router.get('/banners', asyncHandler(async (_req, res) => {
  const rows = await HomeBanner.find({ active: true }).sort({ position: 1, createdAt: 1 }).limit(8).lean();
  res.json({ data: rows.map((b) => ({ id: String(b._id), image: b.image })) });
}));

/** GET /showcase — the curated lists on the home page. */
router.get('/showcase', asyncHandler(async (_req, res) => {
  const [featured, trending, elite] = await Promise.all([projects('featured-projects'), projects('trending-projects'), eliteProperties()]);
  res.json({ data: { featured_projects: featured, trending_projects: trending, elite_properties: elite } });
}));

// Verified FAIRA members who agreed to a public profile, on active, approved accounts.
const SHOWN = { role: { $in: faira.ROLES }, status: 'active', approvalStatus: 'approved', 'fairaMembership.status': 'verified', 'fairaMembership.showPublicly': true };

/** GET /faira-members — the home page's National and State board carousels. */
router.get('/faira-members', publicProfile, asyncHandler(async (_req, res) => {
  const board = async (name) => {
    const rows = await User.find({ ...SHOWN, 'fairaMembership.boardAffiliation': name })
      .select('+fairaMembership').sort({ 'fairaMembership.verifiedAt': 1 }).limit(30).lean();
    return rows.map((u) => ({
      id: String(u._id),
      name: u.name,
      designation: faira.designationLabel(u.fairaMembership) || null,
      company_name: u.companyName || null,
      state: u.fairaMembership.state || null,
      has_photo: !!u.fairaMembership.profilePhoto?.fileKey,
    }));
  };
  const [national, state] = await Promise.all([board('National Board'), board('State Board')]);
  res.json({ data: { national, state } });
}));

/** The member's FAIRA profile photo — only while verified and consented; their certificate and ID card are never served here. */
router.get('/faira-members/:id/photo', publicProfile, asyncHandler(async (req, res) => {
  if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) throw new HttpError(404, 'Not found');
  const u = await User.findOne({ _id: req.params.id, ...SHOWN }).select('+fairaMembership').lean();
  const photo = u?.fairaMembership.profilePhoto;
  if (!photo?.fileKey) throw new HttpError(404, 'Not found');
  const buffer = await readDocument(photo);
  res.setHeader('Content-Type', photo.mimeType || 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(buffer);
}));

module.exports = router;
