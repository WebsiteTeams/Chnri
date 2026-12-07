const router = require('express').Router();
const { SECTIONS, orderOf } = require('../services/homeSections');
const { propertyCards } = require('../services/propertyCards');
const { asyncHandler, toSnakeCase } = require('../utils/helpers');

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

/** GET /showcase — the curated lists on the home page. */
router.get('/showcase', asyncHandler(async (_req, res) => {
  const [featured, trending, elite] = await Promise.all([projects('featured-projects'), projects('trending-projects'), eliteProperties()]);
  res.json({ data: { featured_projects: featured, trending_projects: trending, elite_properties: elite } });
}));

module.exports = router;
