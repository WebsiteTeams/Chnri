// What "a provider is registered for / live in a division" means — the one
// place routes ask. The professional division's status is derived from the
// existing verification lifecycle; the home division keeps its own.
const User = require('../../models/User');
const ServiceProviderProfile = require('../../models/ServiceProviderProfile');
const provider = require('../serviceProvider');
const { HttpError } = require('../../utils/helpers');

const DIVISIONS = ['professional', 'home'];

/** Accounts from before divisions existed have none stored: they are professional. */
const divisionsOf = (profile) => (profile?.divisions?.length ? [...profile.divisions] : ['professional']);

const PROFESSIONAL_FROM_LIFECYCLE = {
  draft: 'draft', resubmission_required: 'draft',
  submitted: 'submitted', under_review: 'submitted', verified: 'submitted',
  active: 'active', rejected: 'rejected', suspended: 'suspended', expired: 'suspended',
};

function statusOf(profile) {
  const has = divisionsOf(profile);
  const home = profile?.homeStatus && profile.homeStatus !== 'none' ? profile.homeStatus : 'draft';
  return {
    professional: has.includes('professional') ? PROFESSIONAL_FROM_LIFECYCLE[profile?.lifecycleStatus || 'draft'] || 'draft' : 'none',
    home: has.includes('home') ? home : 'none',
  };
}

const isActive = (profile, division) => statusOf(profile)[division] === 'active';

function assertDivision(profile, division) {
  if (!divisionsOf(profile).includes(division)) throw new HttpError(403, `Your account is not registered for ${division} services`);
}

/**
 * Accounts that must not be public in a division. Professional follows the
 * existing publishing rule (approved, not suspended). Home does not wait for
 * the professional approval, so only suspension or a rejected account hides it.
 */
async function hiddenOwners(division) {
  if (division === 'home') return User.find({ $or: [{ status: 'suspended' }, { approvalStatus: 'rejected' }] }).distinct('_id');
  return provider.hiddenOwnerIds();
}

/** Users whose profile in `division` the public may see. */
async function listedOwnerIds(division) {
  const filter = division === 'home'
    ? { divisions: 'home', homeStatus: 'active' }
    : { lifecycleStatus: 'active', $or: [{ divisions: 'professional' }, { divisions: { $exists: false } }, { divisions: { $size: 0 } }] };
  const [ids, hidden] = await Promise.all([ServiceProviderProfile.find(filter).distinct('user'), hiddenOwners(division)]);
  const blocked = new Set(hidden.map(String));
  return ids.filter((id) => !blocked.has(String(id)));
}

/** May this one account be shown to the public in `division`? */
async function isListed(userId, division) {
  const profile = await ServiceProviderProfile.findOne({ user: userId }).lean();
  if (!profile || !isActive(profile, division)) return false;
  const user = await User.findById(userId).select('status approvalStatus').lean();
  if (!user || user.status === 'suspended') return false;
  return division === 'home' ? user.approvalStatus !== 'rejected' : provider.canPublish(user);
}

/** What the dashboard shows each provider, by division. */
const MODULES = {
  common: ['overview', 'profile', 'verification', 'notifications', 'analytics', 'settings'],
  professional: ['portfolio', 'expertise', 'services', 'projects', 'qualifications', 'enquiries', 'consultations', 'reviews'],
  home: ['business_profile', 'services', 'pricing', 'locations', 'availability', 'bookings', 'orders', 'payments', 'reviews'],
};
const modulesFor = (profile) => ({ common: MODULES.common, ...Object.fromEntries(divisionsOf(profile).map((d) => [d, MODULES[d]])) });

module.exports = { DIVISIONS, divisionsOf, statusOf, isActive, assertDivision, listedOwnerIds, isListed, hiddenOwners, modulesFor, MODULES };
