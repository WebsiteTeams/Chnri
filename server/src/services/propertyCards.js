const PropertyImage = require('../models/PropertyImage');
const view = require('./propertyView');

/** Public cards for a set of listings, with a few photos each, in one query. */
async function propertyCards(rows) {
  const photos = await PropertyImage.find({ property: { $in: rows.map((r) => r._id) }, category: { $nin: ['floor-plan', 'layout-plan', 'panorama'] } })
    .sort({ sortOrder: 1, _id: 1 }).select('property url').lean();
  const byProperty = new Map();
  for (const p of photos) byProperty.set(String(p.property), [...(byProperty.get(String(p.property)) || []), p.url]);
  return rows.map((r) => {
    const urls = byProperty.get(String(r._id)) || (r.coverImage ? [r.coverImage] : []);
    const ordered = r.coverImage ? [r.coverImage, ...urls.filter((u) => u !== r.coverImage)] : urls;
    return { ...view.publicProperty(r), photos: ordered.slice(0, 6), photo_count: ordered.length };
  });
}

module.exports = { propertyCards };
