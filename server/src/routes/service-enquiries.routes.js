// Professional Services enquiries. An enquiry is a Lead (so scoring, telecalling
// and the lister's lead board all keep working), addressed to a provider's
// portfolio. Moving a lead through its stages stays in /api/leads.
const router = require('express').Router();
const { z } = require('zod');
const Lead = require('../models/Lead');
const ProfessionalProfile = require('../models/ProfessionalProfile');
const divisions = require('../services/servicesPlatform/divisions');
const leadEngine = require('../services/leadEngine');
const leadNotes = require('../services/leadNotes');
const notify = require('../services/notify');
const { openLead, requireConsent, consentField } = require('../services/enquiry');
const { leadSubmission } = require('../middleware/rateLimits');
const { requireAuth, optionalAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, nn, paginate, HttpError } = require('../utils/helpers');

const THANK_YOU = 'Thank you! Your enquiry has been sent to the professional.';
const TYPES = ['general', 'consultation', 'quote'];

const schema = z.object({
  professional: z.string().trim().min(1).max(160), // portfolio id or slug
  name: z.string().trim().min(2, 'Enter your name').max(120),
  phone: z.string().regex(/^[0-9]{10}$/, 'Enter a valid 10 digit mobile number'),
  email: z.string().email('Enter a valid email').optional().or(z.literal('')),
  message: z.string().trim().max(1500).optional(),
  enquiry_type: z.enum(TYPES).optional(),
  preferred_mode: z.enum(['call', 'video', 'visit', 'chat']).optional(),
  preferred_at: z.string().datetime({ offset: true }).optional(),
  consent: consentField(),
  channel: z.enum(['website', 'microsite']).optional(),
});

/** The portfolio, if the public may enquire with it: live and verified. */
async function enquirable(key) {
  const filter = /^[0-9a-fA-F]{24}$/.test(key) ? { _id: key } : { slug: key };
  const portfolio = await ProfessionalProfile.findOne(filter).select('user slug displayName status').lean();
  if (!portfolio || portfolio.status !== 'published' || !await divisions.isListed(portfolio.user, 'professional')) throw new HttpError(404, 'Professional not found');
  return portfolio;
}

router.post('/', leadSubmission, optionalAuth, asyncHandler(async (req, res) => {
  const d = schema.parse(req.body);
  requireConsent(d);
  const portfolio = await enquirable(d.professional);
  if (req.user && String(req.user._id) === String(portfolio.user)) throw new HttpError(422, 'You cannot send an enquiry to yourself');
  const preferredAt = d.preferred_at ? new Date(d.preferred_at) : null;
  if (preferredAt && preferredAt.getTime() < Date.now() - 60 * 1000) throw new HttpError(422, 'Choose a time in the future');
  const type = d.enquiry_type || 'general';

  const { lead, created } = await openLead({
    receiver: portfolio.user,
    sender: req.user ? req.user._id : null,
    professional: portfolio._id,
    enquiryType: type,
    ...(d.preferred_mode ? { preferredMode: d.preferred_mode } : {}),
    ...(preferredAt ? { preferredAt } : {}),
    name: d.name,
    ...(d.consent ? { consentAt: new Date() } : {}),
    email: nn(d.email),
    phone: d.phone,
    message: nn(d.message),
    source: 'service',
  }, { channel: d.channel });

  if (!created) {
    if (nn(d.message)) await leadNotes.addNote(lead._id, { text: `Enquired again: ${d.message}`.slice(0, 1000) });
    return res.status(200).json({ message: THANK_YOU });
  }
  await leadEngine.processLead(lead._id.toString());
  await notify.notify({
    user_id: portfolio.user,
    kind: 'service',
    title: type === 'consultation' ? 'New consultation request' : 'New enquiry on your portfolio',
    body: `${d.name} (${d.phone}) wants to hear from you — tap to follow up.`,
    link: '/dashboard/leads',
  });
  res.status(201).json({ message: THANK_YOU });
}));

const shape = (l) => ({
  id: String(l._id), name: l.name, phone: l.phone, email: l.email || null, message: l.message || null,
  enquiry_type: l.enquiryType || 'general', preferred_mode: l.preferredMode || null, preferred_at: l.preferredAt || null,
  status: l.status, temperature: l.temperature, created_at: l.createdAt,
});

// enquiries the signed-in provider has received
router.get('/mine', requireAuth, requireRole('service'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { receiver: req.user._id, source: 'service', professional: { $ne: null }, 'rejections.by': { $ne: req.user._id } };
  if (TYPES.includes(req.query.type)) filter.enquiryType = req.query.type;
  if (typeof req.query.status === 'string' && req.query.status) filter.status = req.query.status.slice(0, 30);
  const [rows, total] = await Promise.all([
    Lead.find(filter).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).lean(),
    Lead.countDocuments(filter),
  ]);
  res.json({ data: rows.map(shape), page, limit, total, pages: Math.ceil(total / limit) });
}));

// enquiries the signed-in person has sent: what they sent and where it stands, nothing of the provider's notes
router.get('/sent', requireAuth, asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { sender: req.user._id, professional: { $ne: null } };
  const [rows, total] = await Promise.all([
    Lead.find(filter).populate('professional', 'slug displayName photo').sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).lean(),
    Lead.countDocuments(filter),
  ]);
  res.json({
    data: rows.map((l) => ({
      id: String(l._id), message: l.message || null, enquiry_type: l.enquiryType || 'general', preferred_mode: l.preferredMode || null,
      preferred_at: l.preferredAt || null, status: l.status, created_at: l.createdAt,
      professional: l.professional ? { slug: l.professional.slug, name: l.professional.displayName, photo: l.professional.photo || null } : null,
    })),
    page, limit, total, pages: Math.ceil(total / limit),
  });
}));

module.exports = router;
