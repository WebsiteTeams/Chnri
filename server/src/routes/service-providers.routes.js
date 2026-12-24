// The signed-in provider's one account across both service divisions.
const router = require('express').Router();
const { z } = require('zod');
const Lead = require('../models/Lead');
const ProfessionalProject = require('../models/ProfessionalProject');
const ProfessionalProfile = require('../models/ProfessionalProfile');
const HomeServiceBusiness = require('../models/HomeServiceBusiness');
const HomeService = require('../models/HomeService');
const ServiceBooking = require('../models/ServiceBooking');
const provider = require('../services/serviceProvider');
const divisions = require('../services/servicesPlatform/divisions');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/helpers');

router.use(requireAuth, requireRole('service'));

async function summary(user) {
  const profile = await provider.getOrCreateProfile(user._id);
  const has = divisions.divisionsOf(profile);
  const [newEnquiries, projects, portfolio, business, pendingBookings] = await Promise.all([
    has.includes('professional') ? Lead.countDocuments({ receiver: user._id, source: 'service', status: 'new', professional: { $ne: null }, 'rejections.by': { $ne: user._id } }) : 0,
    has.includes('professional') ? ProfessionalProject.countDocuments({ user: user._id }) : 0,
    has.includes('professional') ? ProfessionalProfile.findOne({ user: user._id }).select('status slug').lean() : null,
    has.includes('home') ? HomeServiceBusiness.findOne({ user: user._id }).select('status slug').lean() : null,
    has.includes('home') ? ServiceBooking.countDocuments({ provider: user._id, status: 'pending' }) : 0,
  ]);
  const activeServices = business ? await HomeService.countDocuments({ business: business._id, status: 'active' }) : 0;
  return {
    divisions: has,
    division_status: divisions.statusOf(profile),
    modules: divisions.modulesFor(profile),
    verification: {
      lifecycle: profile.lifecycleStatus, identity: profile.identityStatus, qualification: profile.qualificationStatus,
      category: profile.category || null, completion: profile.completionPct(), rejection_reason: profile.rejectionReason || null,
      home_reason: profile.homeReason || null,
    },
    account: { approval: user.approvalStatus, suspended: user.status === 'suspended', can_publish: provider.canPublish(user) },
    home: has.includes('home') ? { business_status: business?.status || 'draft', slug: business?.slug || null, active_services: activeServices, pending_bookings: pendingBookings } : null,
    professional: has.includes('professional') ? { portfolio_status: portfolio?.status || 'draft', slug: portfolio?.slug || null, projects, new_enquiries: newEnquiries } : null,
  };
}

router.get('/me', asyncHandler(async (req, res) => {
  res.json({ data: await summary(req.user) });
}));

const divisionBody = z.object({ division: z.enum(['professional', 'home']) });

// A division can be added any time. Its own verification starts from there.
router.post('/me/divisions', asyncHandler(async (req, res) => {
  const { division } = divisionBody.parse(req.body);
  const profile = await provider.getOrCreateProfile(req.user._id);
  const has = divisions.divisionsOf(profile);
  if (has.includes(division)) throw new HttpError(409, `Already registered for ${division} services`);
  const next = [...has, division];
  const set = { divisions: next };
  if (division === 'home' && (!profile.homeStatus || profile.homeStatus === 'none')) set.homeStatus = 'draft';
  await profile.constructor.updateOne({ _id: profile._id }, { $set: set });
  res.status(201).json({ data: await summary(req.user) });
}));

// Only a division that is not live and not awaiting review may be dropped, and never the last one.
router.delete('/me/divisions/:division', asyncHandler(async (req, res) => {
  const { division } = divisionBody.parse({ division: req.params.division });
  const profile = await provider.getOrCreateProfile(req.user._id);
  const has = divisions.divisionsOf(profile);
  if (!has.includes(division)) throw new HttpError(404, 'You are not registered for that division');
  if (has.length === 1) throw new HttpError(409, 'An account needs at least one division');
  if (!['none', 'draft', 'rejected'].includes(divisions.statusOf(profile)[division])) {
    throw new HttpError(409, 'This division is live or under review. Contact support to remove it.');
  }
  const set = { divisions: has.filter((d) => d !== division) };
  if (division === 'home') set.homeStatus = 'none';
  await profile.constructor.updateOne({ _id: profile._id }, { $set: set });
  res.json({ data: await summary(req.user) });
}));

module.exports = router;
