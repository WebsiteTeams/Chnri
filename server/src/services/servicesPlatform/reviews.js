// Reviews and the ratings they add up to.
const ServiceReview = require('../../models/ServiceReview');
const ProfessionalProfile = require('../../models/ProfessionalProfile');
const HomeServiceBusiness = require('../../models/HomeServiceBusiness');

const EDIT_WINDOW_MS = 7 * 24 * 3600 * 1000;

/** Recomputes the stored rating from the reviews that are showing. */
async function recalculate({ professional, business }) {
  const key = professional ? { professional } : { business };
  const [row] = await ServiceReview.aggregate([{ $match: { ...key, status: 'visible' } }, { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }]);
  const rating = row ? { avg: Math.round(row.avg * 100) / 100, count: row.count } : { count: 0 };
  const Model = professional ? ProfessionalProfile : HomeServiceBusiness;
  await Model.updateOne({ _id: professional || business }, row ? { $set: { rating } } : { $set: { 'rating.count': 0 }, $unset: { 'rating.avg': 1 } });
  return row ? rating : { avg: null, count: 0 };
}

/** "Meera K." — a reviewer is never more than a first name and an initial. */
function reviewerName(name = '') {
  const [first = 'Customer', ...rest] = String(name).trim().split(/\s+/);
  const last = rest[rest.length - 1];
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}

const publicShape = (r, customerName) => ({
  id: String(r._id), rating: r.rating, title: r.title || null, comment: r.comment || null, reviewer: reviewerName(customerName),
  created_at: r.createdAt, reply: r.providerReply?.text ? { text: r.providerReply.text, at: r.providerReply.at } : null,
});

/** A page of the visible reviews of one target, with the reviewer names filled in. */
async function pageOf(filter, { skip = 0, limit = 10 } = {}) {
  const [rows, total] = await Promise.all([
    ServiceReview.find({ ...filter, status: 'visible' }).populate('customer', 'name').sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    ServiceReview.countDocuments({ ...filter, status: 'visible' }),
  ]);
  return { items: rows.map((r) => publicShape(r, r.customer?.name)), total };
}

module.exports = { recalculate, publicShape, pageOf, reviewerName, EDIT_WINDOW_MS };
