// Public listing search. Only approved listings can match, and only public
// fields can be searched: nothing here reads an exact address, a survey number
// or the owner's minimum price.
const mongoose = require('mongoose');
const Property = require('../models/Property');
const User = require('../models/User');
const { SQFT_PER } = require('./propertyView');
const { escapeRegex } = require('../utils/helpers');

const POSTED_BY_ROLES = ['owner', 'agent', 'builder', 'service'];

/** The listing's main area in square feet, whatever unit it was entered in. */
const AREA_SQFT = {
  $multiply: [
    { $ifNull: ['$builtUpArea', { $ifNull: ['$specs.plotArea', { $ifNull: ['$specs.totalArea', 0] }] }] },
    { $switch: { branches: Object.entries(SQFT_PER).map(([unit, k]) => ({ case: { $eq: ['$areaUnit', unit] }, then: k })), default: 1 } },
  ],
};

// a number that is not a number is ignored rather than sent to Mongo as NaN
const num = (v) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

function availabilityClause(value) {
  if (value === 'sold' || value === 'rented') return { status: value };
  const building = { $or: [{ availability: 'under-construction' }, { availability: { $exists: false }, possession: 'under-construction' }] };
  if (value === 'under-construction') return { status: 'active', ...building };
  if (value === 'available') return { status: 'active', $nor: building.$or };
  return null;
}

async function buildFilterFromParams(q = {}) {
  const filter = { status: 'active' };
  const and = [];

  if (q.availability) {
    const clause = availabilityClause(q.availability);
    if (clause) { delete filter.status; and.push(clause); }
  }
  if (q.purpose) filter.purpose = String(q.purpose);
  if (list(q.type).length) filter.propertyType = { $in: list(q.type) };
  if (q.city) filter.city = String(q.city);
  if (q.locality) filter.locality = new RegExp(escapeRegex(q.locality), 'i');
  const bhks = list(q.bhk).map(Number).filter(Boolean);
  // 5 stands for "5 or more"
  if (bhks.includes(5)) and.push({ $or: [{ bhk: { $in: bhks } }, { bhk: { $gte: 5 } }] });
  else if (bhks.length) filter.bhk = { $in: bhks };
  if (num(q.minPrice) !== null) filter.price = { ...filter.price, $gte: num(q.minPrice) };
  if (num(q.maxPrice) !== null) filter.price = { ...filter.price, $lte: num(q.maxPrice) };
  if (num(q.minArea) !== null) and.push({ $expr: { $gte: [AREA_SQFT, num(q.minArea)] } });
  if (num(q.maxArea) !== null) and.push({ $expr: { $and: [{ $gt: [AREA_SQFT, 0] }, { $lte: [AREA_SQFT, num(q.maxArea)] }] } });
  if (list(q.furnishing).length) filter.furnishing = { $in: list(q.furnishing) };
  if (q.facing) filter.facing = new RegExp(`^${escapeRegex(q.facing)}$`, 'i');
  if (q.possession) filter.possession = String(q.possession);
  if (q.postedBy && POSTED_BY_ROLES.includes(q.postedBy)) {
    const posters = await User.find({ role: q.postedBy }).select('_id').lean();
    filter.user = { $in: posters.map((u) => u._id) };
  }
  if (q.owner && mongoose.Types.ObjectId.isValid(q.owner)) filter.user = new mongoose.Types.ObjectId(String(q.owner));
  if (q.featured === 'true' || q.featured === true) filter.isFeatured = true;
  if (q.verified === 'true' || q.verified === true) filter.isVerified = true;
  if (q.hasTour === 'true' || q.hasTour === true) filter.tourUrl = { $ne: null, $exists: true };
  if (list(q.amenities).length) filter.amenities = { $all: list(q.amenities) };
  if (q.q) {
    const re = new RegExp(escapeRegex(q.q), 'i');
    and.push({ $or: [{ title: re }, { locality: re }, { city: re }, { description: re }] });
  }
  if (and.length) filter.$and = and;

  return { filter };
}

const SORTS = {
  newest: { createdAt: -1 },
  'price-low': { price: 1, createdAt: -1 },
  'price-high': { price: -1, createdAt: -1 },
  'area-high': { area_sqft: -1, createdAt: -1 },
  'area-low': { area_sqft: 1, createdAt: -1 },
  relevance: { relevance: -1, createdAt: -1 },
  popular: { views: -1 },
};
const DEFAULT_SORT = { isFeatured: -1, createdAt: -1 };

/** How well a listing matches the search text, then how much it is vouched for. */
function relevance(q) {
  const hit = (field, weight) => (q
    ? { $cond: [{ $regexMatch: { input: { $ifNull: [`$${field}`, ''] }, regex: escapeRegex(q), options: 'i' } }, weight, 0] }
    : 0);
  const flag = (field, weight) => ({ $cond: [{ $eq: [`$${field}`, true] }, weight, 0] });
  return { $add: [hit('title', 8), hit('locality', 6), hit('city', 4), hit('description', 1), flag('isFeatured', 3), flag('isVerified', 2)] };
}

/** One page of results, sorted. Sorting by area or relevance needs a computed
 *  value, so those run as an aggregation. */
async function searchListings(q, { skip = 0, limit = 12 } = {}) {
  const { filter } = await buildFilterFromParams(q);
  const sort = SORTS[q.sort] || DEFAULT_SORT;
  const populate = { path: 'user', select: 'name role companyName avatarUrl isVerified' };
  const computed = 'area_sqft' in sort ? { area_sqft: AREA_SQFT } : ('relevance' in sort ? { relevance: relevance(q.q) } : null);
  // the page and the total do not depend on each other, so they are read together
  const [rows, total] = await Promise.all([
    computed
      ? Property.aggregate([{ $match: filter }, { $addFields: computed }, { $sort: { ...sort, _id: 1 } }, { $skip: skip }, { $limit: limit }])
        .then((found) => Property.populate(found, populate))
      : Property.find(filter).populate(populate).sort({ ...sort, _id: 1 }).skip(skip).limit(limit).lean(),
    Property.countDocuments(filter),
  ]);
  return { rows, total };
}

module.exports = { buildFilterFromParams, searchListings, SORTS, AREA_SQFT };
