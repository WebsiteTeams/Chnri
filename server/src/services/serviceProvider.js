// The one place that answers questions about a service provider: may they
// publish, are they verified, which documents are current, and what follows
// from a review decision. Routes ask here instead of deciding for themselves.
const User = require('../models/User');
const Notification = require('../models/Notification');
const { HttpError } = require('../utils/helpers');
const ServiceProviderProfile = require('../models/ServiceProviderProfile');
const ServiceProviderDocument = require('../models/ServiceProviderDocument');
const { getRule, qualificationRequired, permittedOfferings, OFFERING_CATEGORIES } = require('../config/serviceCategoryRules');

const IDENTITY_DOC_TYPES = ['pan', 'coi_incorporation', 'gst_certificate', 'partnership_deed'];

/** The identity uploads that make sense for each kind of business. */
const IDENTITY_DOCS_BY_ENTITY = {
  individual: ['pan', 'gst_certificate'],
  proprietorship: ['pan', 'gst_certificate', 'coi_incorporation'],
  partnership: ['pan', 'partnership_deed', 'gst_certificate'],
  llp: ['pan', 'coi_incorporation', 'gst_certificate'],
  private_limited: ['pan', 'coi_incorporation', 'gst_certificate'],
  public_limited: ['pan', 'coi_incorporation', 'gst_certificate'],
};

const requirementOf = (category) => getRule(category)?.qualificationRequirement || null;
const qualificationApplies = (category) => ['required', 'optional'].includes(requirementOf(category));

/** Which verification track a document belongs to. */
function trackOf(type, category) {
  if (IDENTITY_DOC_TYPES.includes(type)) return 'identity';
  return type === 'other' && !qualificationApplies(category) ? 'identity' : 'qualification';
}
const TRACK_FIELD = { identity: 'identityStatus', qualification: 'qualificationStatus' };

/** Newest first. The first of each type is the current one; earlier uploads are
 *  kept as history and never changed again. */
async function documentsOf(userId) {
  const rows = await ServiceProviderDocument.find({ provider: userId }).sort({ createdAt: -1, _id: -1 }).lean();
  const seen = new Set();
  return rows.map((d) => {
    const current = !seen.has(d.type);
    seen.add(d.type);
    return { ...d, current };
  });
}
const currentIn = (docs, track, category) => docs.filter((d) => d.current && trackOf(d.type, category) === track);

/** Documents whose outcome decides a track. Supporting uploads never do. */
function deciding(docs, track, category) {
  const mine = currentIn(docs, track, category).filter((d) => d.type !== 'other');
  if (track === 'qualification' && qualificationRequired(category)) {
    return mine.filter((d) => getRule(category).requiredDocTypes.includes(d.type));
  }
  return mine.length ? mine : currentIn(docs, track, category);
}

const missingRequired = (docs, category) => (getRule(category)?.requiredDocTypes || [])
  .filter((type) => !docs.some((d) => d.current && d.type === type && d.status !== 'rejected'));

/** One profile per account: the upsert and the unique index make a second one impossible. */
async function getOrCreateProfile(userId) {
  const upsert = () => ServiceProviderProfile.findOneAndUpdate({ user: userId }, { $setOnInsert: { user: userId } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  return upsert().catch((e) => { if (e.code !== 11000) throw e; return upsert(); });
}

/* ------------------------------------------------ the authoritative result */

/** May this account publish services? Written by the approval decision on the
 *  account; suspension is separate and also stops it. */
const canPublish = (user) => !!user && user.status !== 'suspended' && !['pending', 'rejected'].includes(user.approvalStatus);

/** May the public be told this provider is verified? */
function isVerified(user, profile) {
  return canPublish(user) && profile?.lifecycleStatus === 'active' && profile.identityStatus === 'verified'
    && (!qualificationRequired(profile.category) || profile.qualificationStatus === 'verified');
}

/** Accounts whose listings must not be public. */
const hiddenOwnerIds = () => User.find({ $or: [{ status: 'suspended' }, { approvalStatus: { $in: ['pending', 'rejected'] } }] }).distinct('_id');

/** A Mongo filter for the listings the public may see. */
async function publicListingFilter(extra = {}) {
  return { $and: [{ status: 'active', user: { $nin: await hiddenOwnerIds() } }, extra] };
}

/** Listing categories this account may publish under. `restricted` is false
 *  for admins, and for accounts from before verification profiles existed. */
async function categoriesFor(user) {
  const profile = user.role === 'service' ? await ServiceProviderProfile.findOne({ user: user._id }).select('category').lean() : null;
  return profile?.category ? { restricted: true, categories: permittedOfferings(profile.category) } : { restricted: false, categories: OFFERING_CATEGORIES };
}

async function assertCategory(user, category) {
  const { restricted, categories } = await categoriesFor(user);
  if (restricted && !categories.includes(category)) throw new HttpError(422, `Your profession can list under: ${categories.join(', ')}`);
}

/* ------------------------------------------------------- review decisions */

const tell = (user, title, body) => Notification.create({ user, kind: 'system', title: title.slice(0, 200), body: body?.slice(0, 600), link: '/dashboard/service/verification' });

/**
 * Applies a decided track to the profile and, when a required check fails,
 * withdraws the account's approval. The profile is saved.
 */
async function settleTrack(profile, track, decision) {
  profile[TRACK_FIELD[track]] = decision;
  const blocking = track === 'identity' || qualificationRequired(profile.category);
  let withdrawn = false;
  if (decision === 'rejected' && blocking) {
    withdrawn = profile.lifecycleStatus === 'active';
    // a home-only provider never submitted the professional application
    if (profile.lifecycleStatus !== 'draft') profile.lifecycleStatus = 'resubmission_required';
    if (profile.homeStatus === 'active') { profile.homeStatus = 'submitted'; withdrawn = true; }
    await User.updateOne({ _id: profile.user, approvalStatus: 'approved' }, { approvalStatus: 'pending', isVerified: false });
  }
  await profile.save();
  return { blocking, withdrawn };
}

/** The track status that the current documents now add up to. */
function derivedStatus(docs, track, category) {
  const rows = deciding(docs, track, category);
  if (rows.some((d) => d.status === 'rejected')) return 'rejected';
  const complete = rows.length && rows.every((d) => d.status === 'verified')
    && (track !== 'qualification' || !missingRequired(docs, category).length);
  return complete ? 'verified' : 'under_review';
}

module.exports = {
  IDENTITY_DOC_TYPES, IDENTITY_DOCS_BY_ENTITY, TRACK_FIELD,
  requirementOf, qualificationApplies, trackOf, documentsOf, currentIn, deciding, missingRequired,
  getOrCreateProfile, canPublish, isVerified, hiddenOwnerIds, publicListingFilter, categoriesFor, assertCategory, settleTrack, derivedStatus, tell,
};
