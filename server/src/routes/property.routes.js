const router = require('express').Router();
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const Property = require('../models/Property');
const PropertyImage = require('../models/PropertyImage');
const PropertyDocument = require('../models/PropertyDocument');
const PropertyUnit = require('../models/PropertyUnit');
const User = require('../models/User');
const { writeAudit } = require('../services/audit');
const Favorite = require('../models/Favorite');
const Lead = require('../models/Lead');
const Microsite = require('../models/Microsite');
const PriceHistory = require('../models/PriceHistory');
const bot = require('../services/propertyBot');
const searchBot = require('../services/searchBot');
const { buildFilterFromParams: buildFilter, searchListings } = require('../services/filterUtil');
const { requireAuth, optionalAuth, requireRole, requireApproved } = require('../middleware/auth');
const { asyncHandler, makeSlug, nn, paginate, HttpError, escapeRegex } = require('../utils/helpers');
const { parseTourEmbed, allowedHosts } = require('../utils/embed');
const Notification = require('../models/Notification');
const { managesUserId } = require('../services/staffScope');
const { contactAllowed, hideOwnerContact } = require('../services/listingAccess');
const input = require('../services/propertyInput');
const view = require('../services/propertyView');
const life = require('../services/propertyLifecycle');
const review = require('../services/propertyVerification');
const store = require('../utils/fileStore');

// A listing that is under verification or was rejected is not public: only
// its owner, an admin, or the employee assigned to that owner may open it.
const { UNLISTED } = life;
const REVIEWED = ['approved', 'active', 'inactive', 'sold', 'rented']; // passed verification
const CARD_USER = { path: 'user', select: 'name role companyName avatarUrl isVerified' };

async function canSeeUnlisted(user, ownerId) {
  if (!user) return false;
  if (String(user._id) === String(ownerId)) return true;
  return managesUserId(user, ownerId);
}

const imagesOf = (propertyId) => PropertyImage.find({ property: propertyId }).sort({ sortOrder: 1, _id: 1 }).lean();
const shapeImage = (i) => ({ id: String(i._id), url: i.url, sortOrder: i.sortOrder, category: i.category || 'gallery', caption: i.caption || '', alt: i.alt || '' });

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const { rows, total } = await searchListings(req.query, { skip: offset, limit });
  // a few photos per card, in one query
  const photos = await PropertyImage.find({ property: { $in: rows.map((r) => r._id) }, category: { $nin: ['floor-plan', 'layout-plan', 'panorama'] } })
    .sort({ sortOrder: 1, _id: 1 }).select('property url').lean();
  const byProperty = new Map();
  for (const p of photos) byProperty.set(String(p.property), [...(byProperty.get(String(p.property)) || []), p.url]);
  const data = rows.map((r) => {
    const urls = byProperty.get(String(r._id)) || (r.coverImage ? [r.coverImage] : []);
    const ordered = r.coverImage ? [r.coverImage, ...urls.filter((u) => u !== r.coverImage)] : urls;
    return { ...view.publicProperty(r), photos: ordered.slice(0, 6), photo_count: ordered.length };
  });
  res.json({ data, page, limit, total, pages: Math.ceil(total / limit) });
}));

router.get('/meta/cities', asyncHandler(async (_req, res) => {
  const data = await Property.aggregate([
    { $match: { status: 'active' } },
    { $group: { _id: '$city', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);
  res.json({ data: data.map((d) => ({ city: d._id, count: d.count })) });
}));

router.get('/meta/localities', asyncHandler(async (req, res) => {
  const match = { status: 'active' };
  if (req.query.city) match.city = req.query.city;
  if (req.query.q) match.locality = new RegExp(escapeRegex(String(req.query.q).slice(0, 60)), 'i');
  const data = await Property.aggregate([
    { $match: match },
    { $group: { _id: '$locality', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: 20 },
  ]);
  res.json({ data: data.map((d) => ({ locality: d._id, count: d.count })) });
}));

router.get('/mine/list', requireAuth, asyncHandler(async (req, res) => {
  const items = await Property.find({ user: req.user._id }).populate(CARD_USER).sort({ createdAt: -1 }).lean();

  const ids = items.map((p) => p._id);
  const [leadCounts, sites, docs] = await Promise.all([
    Lead.aggregate([{ $match: { property: { $in: ids } } }, { $group: { _id: '$property', count: { $sum: 1 } } }]),
    Microsite.find({ property: { $in: ids } }).select('property status slug publishedAt updatedAt').lean(),
    PropertyDocument.find({ property: { $in: ids } }).select('property type status expiresOn').lean(),
  ]);
  const leads = new Map(leadCounts.map((c) => [String(c._id), c.count]));
  const siteOf = new Map(sites.map((m) => [String(m.property), m]));

  res.json({
    data: items.map((p) => {
      const m = siteOf.get(String(p._id));
      const mine = docs.filter((d) => String(d.property) === String(p._id));
      const missing = review.requiredDocsFor(p).filter((type) => !mine.some((d) => d.type === type && d.status !== 'rejected'));
      return {
        ...view.publicProperty(p),
        lead_count: leads.get(String(p._id)) || 0,
        lifecycle: life.lifecycleOf(p),
        review_note: p.reviewNote || null,
        info_request: p.verification?.infoRequest?.message || null,
        submitted_at: p.verification?.submittedAt || p.createdAt,
        document_count: mine.length,
        missing_documents: missing.map((type) => review.DOC_LABEL[type]),
        microsite: m ? { id: String(m._id), slug: m.slug, status: m.status } : null,
        microsite_state: life.micrositeStateOf(p, m),
      };
    }),
  });
}));

const BOT_UA_RE = /facebookexternalhit|whatsapp|twitterbot|linkedinbot|telegrambot|slackbot|discordbot|pinterest|embedly|quora link preview|vkshare|redditbot|applebot|googlebot|bingbot|w3c_validator/i;
const PURPOSE_LABEL = { sale: 'For Sale', rent: 'For Rent', pg: 'PG / Co-living', lease: 'For Lease' };
const TYPE_LABEL = {
  apartment: 'Apartment', villa: 'Villa', 'independent-house': 'Independent House',
  plot: 'Plot / Land', office: 'Office Space', shop: 'Shop / Showroom',
  warehouse: 'Warehouse', farmhouse: 'Farm House',
};

function formatPrice(n) {
  n = Number(n || 0);
  const trim = (v) => v.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  if (n >= 10000000) return `₹${trim(n / 10000000)} Cr`;
  if (n >= 100000) return `₹${trim(n / 100000)} Lac`;
  if (n >= 1000) return `₹${trim(n / 1000)} K`;
  return `₹${n}`;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// A crawler-facing "microsite" for a single property: WhatsApp/Facebook/etc.
// render this SPA client-side, so they'd otherwise all see the same generic
// index.html tags regardless of which property was shared. Real visitors are
// bounced straight to the normal interactive page — this route never changes
// what a human sees.
router.get('/share/:idOrSlug', asyncHandler(async (req, res) => {
  const key = req.params.idOrSlug;
  const byId = /^[0-9a-fA-F]{24}$/.test(key);
  const clientOrigin = (process.env.CLIENT_URL || 'https://nri-nine.vercel.app').replace(/\/$/, '');

  const property = await Property.findOne(byId ? { _id: key } : { slug: key })
    .populate({ path: 'user', select: 'name role companyName isVerified' })
    .lean();

  if (!property || UNLISTED.includes(property.status)) return res.redirect(302, clientOrigin);

  const targetUrl = `${clientOrigin}/property/${property.slug || key}`;
  const isBot = BOT_UA_RE.test(req.get('user-agent') || '');
  if (!isBot) return res.redirect(302, targetUrl);

  const title = property.title;
  const priceText = formatPrice(property.price) + (property.purpose === 'rent' || property.purpose === 'pg' || property.purpose === 'lease' ? ' / month' : '');
  const description = [
    property.bhk ? `${property.bhk} BHK` : null,
    TYPE_LABEL[property.propertyType],
    PURPOSE_LABEL[property.purpose],
    property.locality && property.city ? `in ${property.locality}, ${property.city}` : null,
    `— ${priceText}`,
  ].filter(Boolean).join(' ');

  const images = await PropertyImage.find({ property: property._id }).sort({ sortOrder: 1, _id: 1 }).limit(5).lean();
  const gallery = images.filter((img) => img.url !== property.coverImage).slice(0, 4);
  const owner = property.user || {};

  const facts = [
    ['Configuration', property.bhk ? `${property.bhk} BHK` : null],
    ['Bathrooms', property.bathrooms || null],
    ['Built-up area', property.builtUpArea ? `${property.builtUpArea.toLocaleString('en-IN')} ${property.areaUnit}` : null],
    ['Furnishing', property.furnishing ? property.furnishing.replace(/-/g, ' ') : null],
    ['Facing', property.facing || null],
    ['Floor', property.floorNo ? `${property.floorNo} of ${property.totalFloors || '—'}` : null],
    ['Possession', property.possession ? property.possession.replace(/-/g, ' ') : null],
  ].filter(([, v]) => v);

  const imageMetaTag = property.coverImage
    ? `<meta property="og:image" content="${escapeHtml(property.coverImage)}">\n    <meta name="twitter:card" content="summary_large_image">`
    : '';

  const heroImg = property.coverImage || 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=1200&q=80';
  const initial = (owner.name || 'R')[0].toUpperCase();

  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}">
    <meta property="og:type" content="product">
    <meta property="og:title" content="${escapeHtml(title)}">
    <meta property="og:description" content="${escapeHtml(description)}">
    <meta property="og:url" content="${escapeHtml(targetUrl)}">
    ${imageMetaTag}
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@700;800&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
    <style>
      :root { --green: #23cc01; --orange: #f4560d; --navy: #0e2a4e; --ink: #0f1b2d; --muted: #63748c; --line: #e4e8ef; --bg: #f5f7fa; }
      * { box-sizing: border-box; }
      body { margin: 0; font-family: Inter, system-ui, sans-serif; background: var(--bg); color: var(--ink); }
      .wrap { max-width: 820px; margin: 0 auto; padding-bottom: 60px; }
      .hero { position: relative; background: var(--navy); }
      .hero img { width: 100%; height: 360px; object-fit: cover; display: block; opacity: .96; }
      .hero-badges { position: absolute; top: 18px; left: 18px; display: flex; gap: 8px; }
      .badge { padding: 6px 13px; border-radius: 99px; font-size: 12px; font-weight: 700; background: #fff; color: var(--navy); }
      .badge.green { background: var(--green); color: #fff; }
      .card { background: #fff; border-radius: 18px; box-shadow: 0 10px 34px rgba(15,27,45,.10); margin: -44px 18px 0; position: relative; padding: 30px; }
      h1 { font-family: 'Plus Jakarta Sans', sans-serif; font-size: 26px; margin: 0 0 6px; line-height: 1.25; }
      .price { font-family: 'Plus Jakarta Sans', sans-serif; font-size: 30px; font-weight: 800; color: var(--green); margin-top: 8px; }
      .addr { color: var(--muted); font-size: 14px; margin: 2px 0 0; }
      .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 16px; padding: 20px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); margin: 22px 0; }
      .facts b { display: block; font-size: 15px; text-transform: capitalize; }
      .facts span { font-size: 12px; color: var(--muted); }
      .section h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .07em; color: var(--muted); margin: 0 0 10px; }
      .section { margin-bottom: 24px; }
      .section p { line-height: 1.7; font-size: 14.5px; margin: 0; white-space: pre-line; }
      .amenities { display: flex; flex-wrap: wrap; gap: 8px; }
      .amenities span { background: var(--bg); border: 1px solid var(--line); padding: 6px 13px; border-radius: 99px; font-size: 13px; }
      .gallery { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
      .gallery img { width: 100%; height: 78px; object-fit: cover; border-radius: 10px; }
      .contact { display: flex; align-items: center; gap: 14px; background: var(--bg); border-radius: 14px; padding: 16px; }
      .contact .av { width: 46px; height: 46px; border-radius: 50%; background: var(--navy); color: #fff; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 17px; }
      .contact .nm { font-weight: 700; font-size: 14.5px; }
      .contact .rl { font-size: 12.5px; color: var(--muted); text-transform: capitalize; }
      .cta { display: block; text-align: center; background: var(--green); color: #fff; text-decoration: none; font-weight: 700; padding: 15px; border-radius: 12px; margin-top: 22px; font-size: 15px; }
      .foot { text-align: center; color: var(--muted); font-size: 12px; margin-top: 26px; }
      .foot a { color: var(--muted); }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="hero">
        <img src="${escapeHtml(heroImg)}" alt="${escapeHtml(title)}">
        <div class="hero-badges">
          <span class="badge">${escapeHtml(PURPOSE_LABEL[property.purpose] || 'For Sale')}</span>
          ${property.isVerified ? '<span class="badge green">Verified</span>' : ''}
        </div>
      </div>

      <div class="card">
        <h1>${escapeHtml(title)}</h1>
        <div class="addr">${escapeHtml([property.location?.showStreet ? property.location.street : null, property.locality, property.city].filter(Boolean).join(', '))}</div>
        <div class="price">${escapeHtml(priceText)}</div>

        ${facts.length ? `<div class="facts">${facts.map(([label, value]) => `
          <div><b>${escapeHtml(value)}</b><span>${escapeHtml(label)}</span></div>`).join('')}
        </div>` : ''}

        ${property.description ? `<div class="section"><h2>About this property</h2><p>${escapeHtml(property.description)}</p></div>` : ''}

        ${property.amenities?.length ? `<div class="section"><h2>Amenities</h2><div class="amenities">${
          property.amenities.map((a) => `<span>${escapeHtml(a)}</span>`).join('')
        }</div></div>` : ''}

        ${gallery.length ? `<div class="section"><h2>Photos</h2><div class="gallery">${
          gallery.map((img) => `<img src="${escapeHtml(img.url)}" alt="">`).join('')
        }</div></div>` : ''}

        ${owner.name ? `<div class="contact">
          <span class="av">${escapeHtml(initial)}</span>
          <div>
            <div class="nm">${escapeHtml(owner.companyName || owner.name)}</div>
            <div class="rl">${escapeHtml(owner.role || 'Owner')}${owner.isVerified ? ' · Verified' : ''}</div>
          </div>
        </div>` : ''}

        <a class="cta" href="${escapeHtml(targetUrl)}">View full listing &amp; enquire →</a>
      </div>

      <div class="foot">Shared via <a href="${escapeHtml(clientOrigin)}">RNI Real Estates</a></div>
    </div>
  </body>
</html>`);
}));

router.get('/:idOrSlug', optionalAuth, asyncHandler(async (req, res) => {
  const key = req.params.idOrSlug;
  const byId = /^[0-9a-fA-F]{24}$/.test(key);

  const property = await Property.findOne(byId ? { _id: key } : { slug: key })
    .populate({ path: 'user', select: 'name role phone email companyName avatarUrl isVerified experienceYears about status' })
    .lean();

  if (!property) throw new HttpError(404, 'Property not found');
  const owner = property.user || {};
  const manager = await canSeeUnlisted(req.user, owner._id);
  if (UNLISTED.includes(property.status) && !manager) throw new HttpError(404, 'Property not found');

  // a view is not an edit: "last updated" stays as it was
  await Property.updateOne({ _id: property._id }, { $inc: { views: 1 } }, { timestamps: false });
  property.views = (property.views || 0) + 1;

  const [images, documents, similarDocs] = await Promise.all([
    imagesOf(property._id),
    PropertyDocument.find({ property: property._id }).select('type status expiresOn').lean(),
    Property.find({ status: 'active', city: property.city, _id: { $ne: property._id }, purpose: property.purpose })
      .populate(CARD_USER).sort({ isFeatured: -1, views: -1 }).limit(4).lean(),
  ]);

  const data = view.publicProperty(property);
  // a sold, rented or paused listing stays readable, but gives out no contact details
  if (!contactAllowed(property, owner) && !manager) hideOwnerContact(data);

  const is_favorite = !!req.user && !!(await Favorite.exists({ user: req.user._id, property: property._id }));

  res.json({
    data: {
      ...data,
      images: images.map(shapeImage),
      similar: similarDocs.map(view.publicProperty),
      is_favorite,
      verification_badge: review.verificationBadge(property, documents),
      ...(manager ? { is_manager: true, review_note: property.reviewNote || null } : {}),
    },
  });
}));

/** GET /:id/manage — everything the lister (or the staff in charge of them)
 *  may see, including the private fields. Never a public route. */
router.get('/:id/manage', requireAuth, asyncHandler(async (req, res) => {
  const property = await Property.findById(req.params.id).populate(CARD_USER).lean();
  if (!property || !(await canSeeUnlisted(req.user, property.user?._id))) throw new HttpError(404, 'Property not found');
  const [images, documents, microsite, leadCount] = await Promise.all([
    imagesOf(property._id),
    PropertyDocument.find({ property: property._id }).select('type status expiresOn').lean(),
    Microsite.findOne({ property: property._id }).select('status slug publishedAt').lean(),
    Lead.countDocuments({ property: property._id }),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({
    data: {
      ...view.managerProperty(property),
      images: images.map(shapeImage),
      lead_count: leadCount,
      required_documents: review.requiredDocsFor(property).map((type) => ({
        type, label: review.DOC_LABEL[type], uploaded: documents.some((d) => d.type === type && d.status !== 'rejected'),
      })),
      microsite: microsite ? { id: String(microsite._id), slug: microsite.slug, status: microsite.status } : null,
      microsite_state: life.micrositeStateOf(property, microsite),
    },
  });
}));

/** tour_embed → the columns to store. undefined = field not sent (leave as is). */
function tourColumns(tour_embed) {
  if (tour_embed === undefined) return null;
  if (tour_embed === null || !tour_embed.trim()) return { tourUrl: null, tourProvider: null };
  const parsed = parseTourEmbed(tour_embed);
  if (!parsed) {
    throw new HttpError(422,
      `That 3D tour link could not be embedded. Supported providers: ${allowedHosts().slice(0, 8).join(', ')}…`);
  }
  return { tourUrl: parsed.url, tourProvider: parsed.provider };
}

async function sendOne(res, id, status = 200, extra = {}) {
  const row = await Property.findById(id).populate(CARD_USER).lean();
  res.status(status).json({ data: { ...view.publicProperty(row), lifecycle: life.lifecycleOf(row), review_note: row.reviewNote || null, ...extra } });
}

router.post('/', requireAuth, requireRole('owner', 'agent', 'builder', 'admin'), requireApproved, asyncHandler(async (req, res) => {
  const d = input.createInput.parse(req.body);
  const isAdmin = req.user.role === 'admin';

  // the same submission sent twice (double click, retry after a lost reply)
  const repeat = d.submission_key && await Property.findOne({ user: req.user._id, submissionKey: d.submission_key }).select('_id').lean();
  if (repeat) return sendOne(res, repeat._id, 200, { duplicate: true });

  const columns = { ...input.toColumns(d, { type: d.property_type, purpose: d.purpose }), ...tourColumns(d.tour_embed) };
  const images = d.images?.length ? d.images : (d.cover_image ? [{ url: d.cover_image }] : []);
  const cover = d.cover_image || images[0]?.url || null;
  // Only an admin's own listing goes live at once. Everyone else's starts
  // under verification, whatever status the request asked for.
  const status = isAdmin ? (d.availability ? life.statusForAvailability(d.availability) : (d.status || 'active')) : 'pending';
  const availability = d.availability && (isAdmin || ['available', 'under-construction'].includes(d.availability)) ? d.availability : undefined;
  const fields = input.nest(columns);

  let property;
  try {
    property = await Property.create({
      ...fields,
      user: req.user._id,
      slug: await makeSlug('properties', d.title),
      areaUnit: d.area_unit,
      priceNegotiable: d.price_negotiable || false,
      amenities: d.amenities || [],
      coverImage: cover,
      availability,
      status,
      submissionKey: d.submission_key,
      verification: isAdmin ? undefined : {
        checklist: true, status: 'pending', submittedAt: new Date(), contentRevision: 1,
        history: [{ action: 'submitted', to: 'pending', by: req.user._id, byRole: req.user.role }],
      },
    });
  } catch (e) {
    const winner = e.code === 11000 && d.submission_key
      && await Property.findOne({ user: req.user._id, submissionKey: d.submission_key }).select('_id').lean();
    if (winner) return sendOne(res, winner._id, 200, { duplicate: true });
    throw e;
  }

  try {
    if (images.length) await PropertyImage.insertMany(images.map((i, n) => ({ ...i, property: property._id, sortOrder: n })));
    await PriceHistory.create({ property: property._id, price: d.price, alerted: true });
  } catch (e) {
    // no half-saved listing: the lister can simply submit again
    await Promise.allSettled([Property.deleteOne({ _id: property._id }), PropertyImage.deleteMany({ property: property._id })]);
    console.error('[property] submission not saved:', e.message);
    throw new HttpError(500, 'Your property could not be saved. Nothing was submitted; please try again.');
  }

  if (property.status === 'pending') {
    // the listing is saved: a failed notice must not make the lister submit twice
    await review.tellReviewers(req.user, property, `New property to verify: ${property.title}`, req.user.name)
      .catch((e) => console.error('[property] reviewers not notified:', e.message));
  }
  return sendOne(res, property._id, 201);
}));

/** Brings the stored photos to the requested list, touching only what differs.
 *  New ones are written before old ones are removed. */
async function syncImages(propertyId, wanted) {
  const current = await imagesOf(propertyId);
  const unused = [...current];
  const writes = [];
  const added = [];
  wanted.forEach((image, sortOrder) => {
    const i = unused.findIndex((c) => c.url === image.url);
    if (i < 0) return added.push({ ...image, property: propertyId, sortOrder });
    const [kept] = unused.splice(i, 1);
    const set = {};
    for (const [k, v] of Object.entries({ ...image, sortOrder })) if (k !== 'url' && (kept[k] ?? '') !== v) set[k] = v;
    if (Object.keys(set).length) writes.push({ updateOne: { filter: { _id: kept._id }, update: { $set: set } } });
    return null;
  });
  if (added.length) await PropertyImage.insertMany(added);
  if (writes.length) await PropertyImage.bulkWrite(writes);
  if (unused.length) await PropertyImage.deleteMany({ _id: { $in: unused.map((u) => u._id) } });
}

router.put('/:id', requireAuth, asyncHandler(async (req, res) => {
  const id = req.params.id;
  const existing = await Property.findById(id).lean();
  if (!existing) throw new HttpError(404, 'Property not found');
  if (existing.user.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
    throw new HttpError(403, 'You can only edit your own listings');
  }
  const isAdmin = req.user.role === 'admin';
  const d = input.updateInput.parse(req.body);
  // Until a reviewer approves it, the lister cannot move a listing to any
  // live status themselves — only the review can.
  const awaitingReview = !isAdmin && UNLISTED.includes(existing.status);

  const type = d.property_type || existing.propertyType;
  const purpose = d.purpose || existing.purpose;
  const columns = { ...input.toColumns(d, { type, purpose }), ...tourColumns(d.tour_embed) };
  if (d.cover_image !== undefined) columns.coverImage = d.cover_image;
  if (type !== existing.propertyType || purpose !== existing.purpose) {
    const applies = input.groupsFor(type, purpose);
    for (const name of input.TYPE_GROUPS) {
      if (!applies.includes(name) && existing[name]) {
        for (const k of Object.keys(columns)) if (k.startsWith(`${name}.`)) delete columns[k];
        columns[name] = null;
      }
    }
    if (input.NO_ROOMS.includes(type)) for (const k of input.ROOM_FIELDS) if (existing[k] !== undefined) columns[k] = null;
  }

  // availability and the older `status` are two views of one thing
  if (d.availability && !awaitingReview) {
    columns.availability = d.availability;
    columns.status = d.status || life.statusForAvailability(d.availability);
  } else if (d.availability && ['available', 'under-construction'].includes(d.availability)) {
    columns.availability = d.availability;
  } else if (d.status && !awaitingReview) {
    columns.status = d.status;
    const named = { sold: 'sold', rented: 'rented', inactive: 'paused', active: existing.availability === 'under-construction' ? 'under-construction' : 'available' };
    columns.availability = named[d.status];
  }
  // nor put one back on sale while their account is not approved
  if (!isAdmin && !awaitingReview && columns.status === 'active' && existing.status !== 'active'
      && ['pending', 'rejected'].includes(req.user.approvalStatus)) {
    throw new HttpError(403, 'Your account needs approval before a listing can go live');
  }

  // photos: adding or removing one changes what was reviewed; order and captions do not
  let photosChanged = false;
  if (d.images || d.cover_image) {
    const current = (await imagesOf(id)).map((i) => i.url);
    if (d.images) {
      const wanted = d.images.map((i) => i.url);
      photosChanged = JSON.stringify([...current].sort()) !== JSON.stringify([...wanted].sort());
      if (d.cover_image === undefined && wanted.length) columns.coverImage = wanted[0];
    }
    if (d.cover_image && d.cover_image !== existing.coverImage && !current.includes(d.cover_image)) photosChanged = true;
  }

  const changedFacts = review.materialChanges(existing, columns);
  const material = changedFacts.length > 0 || photosChanged;
  const edited = Object.keys(columns).length > 0 || !!d.images;
  // Editing a rejected listing sends it back for another review.
  const resubmitted = !isAdmin && existing.status === 'rejected' && edited;
  // So does changing what a buyer relies on, on a listing that was approved
  // (the policy: services/propertyVerification.js MATERIAL_FIELDS).
  const needsReReview = !isAdmin && REVIEWED.includes(existing.status) && material;
  const answered = !isAdmin && existing.status === 'pending' && !!existing.verification?.infoRequest?.message && edited;

  const set = {};
  const unset = {};
  for (const [path, value] of Object.entries(columns)) {
    if (value === null) unset[path] = 1; else set[path] = value;
  }
  const update = {};
  if (resubmitted || needsReReview) {
    Object.assign(set, {
      status: 'pending', reviewedBy: null, reviewedAt: null, reviewNote: null, isVerified: false,
      'verification.status': needsReReview ? 'reverification_required' : 'pending', 'verification.submittedAt': new Date(),
    });
    for (const k of ['approvedAt', 'checkedDocuments', 'checkedLocation', 'overrideReason']) unset[`verification.${k}`] = 1;
    update.$push = life.historyPush(req.user, needsReReview ? 'material_change' : 'resubmitted', {
      from: existing.status, to: 'pending', note: [...changedFacts, ...(photosChanged ? ['photos'] : [])].join(', ') || undefined,
    });
  } else if (answered) {
    update.$push = life.historyPush(req.user, 'information_provided', { from: 'pending', to: 'pending' });
  }
  if (answered || resubmitted) unset['verification.infoRequest'] = 1;
  if (!isAdmin && (material || resubmitted)) {
    // what the reviewer had checked was the old version
    Object.assign(set, { 'verification.locationStatus': 'pending', 'verification.legalStatus': 'pending', 'verification.ownershipStatus': 'pending' });
    update.$inc = { 'verification.contentRevision': 1 };
  }

  if (Object.keys(set).length || Object.keys(unset).length) {
    Object.assign(set, { aiSummary: null, aiSummaryAt: null, aiSummarySource: null });
    for (const k of Object.keys(unset)) delete set[k];
    update.$set = set;
    if (Object.keys(unset).length) update.$unset = unset;
    // only from the state that was just read: an approval and an edit cannot cross
    const done = await Property.updateOne({ _id: existing._id, status: existing.status }, update, { runValidators: true });
    if (!done.matchedCount) throw new HttpError(409, 'This listing changed while you were editing. Reload and try again.');
  }

  if (d.price !== undefined && Number(d.price) !== Number(existing.price)) {
    await PriceHistory.create({ property: id, price: Number(d.price) });
  }
  if (d.images) await syncImages(existing._id, d.images);

  if (resubmitted || needsReReview || answered) {
    const title = needsReReview ? `Live property edited — verify again: ${existing.title}`
      : resubmitted ? 'Property resubmitted for verification' : `Information added: ${existing.title}`;
    await review.tellReviewers(req.user, existing, title, req.user.name)
      .catch((e) => console.error('[property] reviewers not notified:', e.message));
  }

  return sendOne(res, id, 200, { reverification_required: needsReReview });
}));

/** The lister's own step after approval: makes the listing public. Approval
 *  never does this, and nothing the lister sends elsewhere can. */
router.post('/:id/publish', requireAuth, requireApproved, asyncHandler(async (req, res) => {
  const existing = await Property.findById(req.params.id).select('user title status availability').lean();
  const own = existing && String(existing.user) === String(req.user._id);
  if (!existing || !(own || req.user.role === 'admin')) throw new HttpError(404, 'Property not found');
  if (existing.status === 'rejected' || existing.status === 'pending') {
    throw new HttpError(409, 'This listing can be published once it is verified and approved');
  }
  if (existing.status !== 'approved') throw new HttpError(409, 'This listing is already published');
  if (!own) {
    const owner = await User.findById(existing.user).select('approvalStatus').lean();
    if (!owner || ['pending', 'rejected'].includes(owner.approvalStatus)) throw new HttpError(409, 'The lister\'s account is not approved');
  }
  const status = existing.availability ? life.statusForAvailability(existing.availability) : 'active';
  // only from the state that was just read: a reopen or an edit cannot be overridden
  const done = await Property.updateOne(
    { _id: existing._id, status: 'approved' },
    { $set: { status }, $push: life.historyPush(req.user, 'published', { from: 'approved', to: status }) }
  );
  if (!done.matchedCount) throw new HttpError(409, 'This listing changed while you were publishing. Reload and try again.');
  if (!own) await writeAudit(req, { targetUser: existing.user, action: 'property_publish', previousStatus: 'approved', newStatus: status, reason: `"${existing.title}"` });
  return sendOne(res, existing._id);
}));

router.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  const id = req.params.id;
  const existing = await Property.findById(id).select('user').lean();
  if (!existing) throw new HttpError(404, 'Property not found');
  if (existing.user.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
    throw new HttpError(403, 'You can only delete your own listings');
  }
  await removeListing(existing._id);
  res.json({ message: 'Listing deleted' });
}));

/** A listing and everything that only belongs to it, private files included. */
async function removeListing(id) {
  const documents = await PropertyDocument.find({ property: id }).select('fileKey').lean();
  await Property.findByIdAndDelete(id);
  await Promise.all([PropertyImage.deleteMany({ property: id }), PropertyDocument.deleteMany({ property: id }), PropertyUnit.deleteMany({ property: id })]);
  await Promise.allSettled(documents.map((doc) => store.remove(store.PRIVATE_DOCUMENTS, doc.fileKey)));
}

router.post('/:id/favorite', requireAuth, asyncHandler(async (req, res) => {
  const id = req.params.id;
  const existing = await Favorite.findOne({ user: req.user._id, property: id }).select('_id').lean();
  if (existing) {
    await Favorite.findByIdAndDelete(existing._id);
    return res.json({ is_favorite: false });
  }
  // only a listing this user could open can be shortlisted
  const property = await Property.findById(id).select('user status').lean();
  if (!property || (UNLISTED.includes(property.status) && !(await canSeeUnlisted(req.user, property.user)))) {
    throw new HttpError(404, 'Property not found');
  }
  await Favorite.create({ user: req.user._id, property: id });
  res.json({ is_favorite: true });
}));

router.get('/favorites/mine', requireAuth, asyncHandler(async (req, res) => {
  const favs = await Favorite.find({ user: req.user._id }).populate({ path: 'property', populate: CARD_USER }).lean();

  // a shortlisted listing that has since gone back under verification (or was
  // rejected) is no longer public, so it drops out of the list
  const items = favs.filter((f) => f.property && !UNLISTED.includes(f.property.status)).map((f) => view.publicProperty(f.property));
  res.json({ data: items });
}));

router.get('/meta/tour-providers', (_req, res) => {
  res.json({ data: allowedHosts() });
});

router.get('/meta/assistant', (_req, res) => {
  res.json({ data: { enabled: bot.hasKey(), suggestions: bot.SUGGESTED } });
});

const botLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many assistant requests. Please try again in a few minutes.' },
});

router.get('/:id/summary', botLimiter, asyncHandler(async (req, res) => {
  const property = await Property.findById(req.params.id)
    .populate({ path: 'user', select: 'name role companyName reraId experienceYears isVerified' })
    .lean();
  if (!property || UNLISTED.includes(property.status)) throw new HttpError(404, 'Property not found');
  const imageCount = await PropertyImage.countDocuments({ property: property._id });

  const enriched = { ...view.publicProperty(property), image_count: imageCount, created_at: property.createdAt };
  // summaries cached before the assistants were limited to public fields are not reused
  if (property.aiSummary && property.aiSummaryView === 2 && req.query.refresh !== '1') {
    return res.json({
      data: {
        summary: property.aiSummary,
        cached: true,
        source: property.aiSummarySource,
        generated_at: property.aiSummaryAt,
      },
    });
  }

  try {
    const { summary, source } = await bot.summarise(enriched);
    await Property.updateOne({ _id: property._id }, { aiSummary: summary, aiSummaryAt: new Date(), aiSummarySource: source, aiSummaryView: 2 }, { timestamps: false });
    res.json({ data: { summary, cached: false, source } });
  } catch (e) {
    if (e.code === 'REFUSAL') throw new HttpError(422, 'The assistant could not summarise this listing.');
    console.error('[bot] summary failed:', e.message);
    res.json({ data: { summary: bot.templateSummary(enriched), cached: false, source: 'template' } });
  }
}));

router.post('/:id/ask', botLimiter, asyncHandler(async (req, res) => {
  const { question, history } = z.object({
    question: z.string().min(2, 'Please type a question').max(500),
    history: z.array(z.object({
      role: z.enum(['user', 'assistant']),
      content: z.string().max(4000),
    })).max(20).optional(),
  }).parse(req.body);

  const property = await Property.findById(req.params.id)
    .populate({ path: 'user', select: 'name role companyName reraId experienceYears isVerified' })
    .lean();
  if (!property || UNLISTED.includes(property.status)) throw new HttpError(404, 'Property not found');
  const imageCount = await PropertyImage.countDocuments({ property: property._id });
  const enriched = { ...view.publicProperty(property), image_count: imageCount };

  try {
    const { answer } = await bot.ask(enriched, question, history || []);
    res.json({ data: { answer } });
  } catch (e) {
    if (e.code === 'NO_API_KEY') {
      throw new HttpError(503, 'The AI assistant is not configured on this server. Add ANTHROPIC_API_KEY to server/.env to enable it.');
    }
    if (e.code === 'REFUSAL') throw new HttpError(422, 'The assistant could not answer that. Try rephrasing.');
    console.error('[bot] ask failed:', e.message);
    throw new HttpError(502, 'The assistant is temporarily unavailable. Please try again.');
  }
}));

router.post('/search-assistant', botLimiter, asyncHandler(async (req, res) => {
  const { query: text } = z.object({
    query: z.string().min(2, 'Tell us what you are looking for').max(300),
  }).parse(req.body);

  const [cityRows, localityRows] = await Promise.all([
    Property.distinct('city', { status: 'active' }),
    Property.distinct('locality', { status: 'active' }),
  ]);

  const { filters, interpretation, source } = await searchBot.parseQuery(text, {
    cities: cityRows,
    localities: localityRows,
  });

  const params = searchBot.toQueryParams(filters);
  const understood = !searchBot.isEmpty(filters);
  const effective = understood ? params : { q: text };

  const { filter, sort } = await buildFilter(effective);
  const orderBy = /\bcheap|affordable|budget|lowest\b/i.test(text) && !filters.maxPrice
    ? { price: 1 }
    : { isFeatured: -1, price: 1 };

  const [rows, total] = await Promise.all([
    Property.find(filter)
      .populate({ path: 'user', select: 'name role companyName avatarUrl isVerified' })
      .sort(orderBy)
      .limit(6)
      .lean(),
    Property.countDocuments(filter),
  ]);

  res.json({
    data: {
      interpretation: understood ? interpretation : `We couldn't pin that down to filters, so here's a text search for "${text}".`,
      understood,
      filters,
      params: effective,
      results: rows.map(view.publicProperty),
      total,
      source,
    },
  });
}));

module.exports = router;
module.exports.removeListing = removeListing;
