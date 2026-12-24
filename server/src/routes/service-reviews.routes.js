// Reading reviews, and what the reviewed provider and RNI's staff can do with them.
// Writing one happens where the review is earned: a completed booking
// (service-bookings.routes.js) or a booked enquiry (professional-services.routes.js).
const router = require('express').Router();
const { z } = require('zod');
const ServiceReview = require('../models/ServiceReview');
const ProfessionalProfile = require('../models/ProfessionalProfile');
const HomeServiceBusiness = require('../models/HomeServiceBusiness');
const reviews = require('../services/servicesPlatform/reviews');
const booking = require('../services/servicesPlatform/booking');
const { assertCanManageId } = require('../services/staffScope');
const { writeAudit } = require('../services/audit');
const { requireAuth } = require('../middleware/auth');
const { publicProfile, servicesLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError } = require('../utils/helpers');

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const slug = (v) => (typeof v === 'string' && /^[a-z0-9-]{1,180}$/.test(v) ? v : null);

// ?professional=<slug> or ?business=<slug> — only reviews that are showing
router.get('/', publicProfile, asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  let filter;
  let rating;
  if (slug(req.query.professional)) {
    const target = await ProfessionalProfile.findOne({ slug: req.query.professional, status: 'published' }).select('_id rating').lean();
    if (!target) throw new HttpError(404, 'Not found');
    filter = { professional: target._id }; rating = target.rating;
  } else if (slug(req.query.business)) {
    const target = await HomeServiceBusiness.findOne({ slug: req.query.business, status: 'published' }).select('_id rating').lean();
    if (!target) throw new HttpError(404, 'Not found');
    filter = { business: target._id }; rating = target.rating;
  } else throw new HttpError(422, 'Say whose reviews you want: professional or business');
  const { items, total } = await reviews.pageOf(filter, { skip: offset, limit });
  res.json({ data: items, summary: { average: rating?.count ? rating.avg : null, count: rating?.count || 0 }, page, limit, total, pages: Math.ceil(total / limit) });
}));

async function find(req) {
  const r = isId(req.params.id) ? await ServiceReview.findById(req.params.id) : null;
  if (!r) throw new HttpError(404, 'Review not found');
  return r;
}
const target = (r) => (r.professional ? { professional: r.professional } : { business: r.business });

// the author may change their words for a week
router.put('/:id', requireAuth, servicesLimit.review, asyncHandler(async (req, res) => {
  const d = z.object({ rating: z.coerce.number().int().min(1).max(5).optional(), title: z.string().trim().max(100).optional(), comment: z.string().trim().max(1500).optional() }).parse(req.body);
  const r = await find(req);
  if (String(r.customer) !== String(req.user._id)) throw new HttpError(404, 'Review not found');
  if (Date.now() - r.createdAt.getTime() > reviews.EDIT_WINDOW_MS) throw new HttpError(409, 'Reviews can be edited for 7 days');
  r.set(d);
  await r.save();
  if (d.rating !== undefined) await reviews.recalculate(target(r));
  res.json({ data: reviews.publicShape(r.toObject(), req.user.name) });
}));

// the provider answers once, and may edit the answer
router.post('/:id/reply', requireAuth, servicesLimit.review, asyncHandler(async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(2, 'Write a reply').max(1000) }).parse(req.body);
  const r = await find(req);
  if (String(r.provider) !== String(req.user._id)) throw new HttpError(404, 'Review not found');
  if (r.status !== 'visible') throw new HttpError(409, 'This review is not showing');
  r.providerReply = { text, at: new Date() };
  await r.save();
  await booking.tell(r.customer, 'The provider replied to your review', text.slice(0, 200), null);
  res.json({ data: reviews.publicShape(r.toObject(), '') });
}));

async function moderate(req, res, status) {
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Add a reason').max(300) }).parse(req.body);
  const r = await find(req);
  if (!['admin', 'employee'].includes(req.user.role)) throw new HttpError(404, 'Review not found');
  await assertCanManageId(req.user, r.provider, 'role'); // an employee only reaches their own providers
  if (r.status === status) throw new HttpError(409, `Already ${status}`);
  r.status = status;
  r.hiddenBy = status === 'hidden' ? req.user._id : undefined;
  r.hiddenReason = status === 'hidden' ? reason : undefined;
  await r.save();
  const rating = await reviews.recalculate(target(r));
  await writeAudit(req, { targetUser: r.provider, action: `service_review_${status === 'hidden' ? 'hide' : 'unhide'}`, reason });
  res.json({ message: status === 'hidden' ? 'Review hidden' : 'Review restored', data: { rating } });
}

router.post('/:id/hide', requireAuth, asyncHandler((req, res) => moderate(req, res, 'hidden')));
router.post('/:id/unhide', requireAuth, asyncHandler((req, res) => moderate(req, res, 'visible')));

module.exports = router;
