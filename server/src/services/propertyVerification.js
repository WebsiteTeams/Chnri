// Verifying a listing: which edits undo an approval, what must be checked before
// one is given, and the review queues.
const Property = require('../models/Property');
const PropertyDocument = require('../models/PropertyDocument');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { reviewersFor } = require('./staffScope');
const { historyPush, UNLISTED } = require('./propertyLifecycle');

/** The re-verification policy: changing any of these on an approved listing
 *  sends it back for review, because the approval was for the old facts.
 *  Marketing and availability details (amenities, furnishing, facing, payment
 *  terms, sold / paused …) are not listed and stay editable. */
const MATERIAL_FIELDS = [
  'title', 'description', 'purpose', 'propertyType', 'bhk', 'builtUpArea', 'carpetArea', 'areaUnit', 'price',
  'address', 'locality', 'city', 'state', 'pincode', 'latitude', 'longitude', 'tourUrl', 'videoUrl', 'floorPlanUrl',
  'reraNumber',
  'specs.totalArea', 'specs.plotArea',
  'location.district', 'location.street', 'location.doorNumber', 'location.surveyNumber', 'location.mapUrl',
  'location.approxLatitude', 'location.approxLongitude',
  'land.length', 'land.width', 'land.classification', 'land.layoutApproval',
  'commercial.subtype', 'ownerInfo.name', 'ownerInfo.ownershipType',
];

const valueAt = (doc, path) => path.split('.').reduce((v, k) => v?.[k], doc);
const same = (a, b) => String(a ?? '') === String(b ?? '');

/** The material columns that `columns` would really change on `existing`. */
const materialChanges = (existing, columns) => MATERIAL_FIELDS
  .filter((f) => f in columns && !same(columns[f], valueAt(existing, f)));

/* ------------------------------------------------------------- checklist */

const REQUIRED_DOCS = { sale: ['sale_deed', 'parent_document', 'encumbrance_certificate'] };
const requiredDocsFor = (p) => REQUIRED_DOCS[p.purpose] || [];

const DOC_LABEL = {
  sale_deed: 'Sale deed', parent_document: 'Parent document', patta: 'Patta', encumbrance_certificate: 'Encumbrance certificate',
  fmb_sketch: 'FMB sketch', approved_layout: 'Approved layout', building_approval: 'Building approval',
  rera_certificate: 'RERA certificate', authorisation_letter: 'Authorisation letter', other: 'Supporting document',
};

/** A verified document past its expiry date is expired. */
const documentState = (d) => (d.status === 'verified' && d.expiresOn && new Date(d.expiresOn) < new Date() ? 'expired' : d.status);

/**
 * What has to be true before a listing can be approved. `override` is false
 * for the one item no one may skip. Listings submitted before these checks
 * existed only need the account check, as before.
 */
function checklistFor(property, owner, documents) {
  const items = [{ key: 'account', label: 'Lister account (KYC) approved', done: owner?.approvalStatus === 'approved', override: false }];
  const v = property.verification || {};
  if (!v.checklist) return items;
  const add = (key, label, done) => items.push({ key, label, done, override: true });
  add('location', 'Exact location checked', v.locationStatus === 'verified');
  const required = requiredDocsFor(property);
  if (required.length) {
    add('ownership', 'Ownership checked', v.ownershipStatus === 'verified');
    add('legal', 'Legal review completed', v.legalStatus === 'verified');
  }
  for (const type of required) {
    add(`doc:${type}`, `${DOC_LABEL[type]} verified`, documents.some((d) => d.type === type && documentState(d) === 'verified'));
  }
  add('documents', 'No uploaded document waiting for a decision', !documents.some((d) => ['uploaded', 'under_review'].includes(d.status)));
  return items;
}

/** What an approval can truthfully be said to have covered, right now. */
function verificationBadge(property, documents) {
  const v = property.verification || {};
  if (!v.approvedAt || UNLISTED.includes(property.status)) return null;
  const stillGood = new Set(documents.filter((d) => documentState(d) === 'verified').map((d) => d.type));
  return {
    approved_at: v.approvedAt,
    location_checked: !!v.checkedLocation,
    documents_checked: (v.checkedDocuments || []).filter((t) => stillGood.has(t)).map((t) => DOC_LABEL[t]),
    rera_number: property.reraNumber || null,
    note: 'RNI reviewed this listing before it was published. This is not a guarantee of legal title; check the documents with your own adviser.',
  };
}

/* ---------------------------------------------------------------- queues */

const QUEUES = ['pending', 'in_review', 'approved', 'rejected', 'reverification_required', 'missing_documents', 'kyc_pending', 'legal_pending'];

/** The Mongo clause for one admin review queue, among `ownerIds`' listings. */
async function queueFilter(queue, ownerIds) {
  switch (queue) {
    case 'pending': return { status: 'pending', 'verification.status': { $nin: ['in_review', 'reverification_required'] } };
    case 'in_review': return { status: 'pending', 'verification.status': 'in_review' };
    case 'reverification_required': return { status: 'pending', 'verification.status': 'reverification_required' };
    case 'approved': return { status: { $nin: ['pending', 'rejected'] } };
    case 'rejected': return { status: 'rejected' };
    case 'legal_pending': return { status: 'pending', purpose: 'sale', 'verification.legalStatus': { $ne: 'verified' } };
    case 'kyc_pending': {
      const waiting = await User.find({ _id: { $in: ownerIds }, approvalStatus: { $ne: 'approved' } }).select('_id').lean();
      return { status: 'pending', user: { $in: waiting.map((u) => u._id) } };
    }
    case 'missing_documents': {
      const sales = await Property.find({ user: { $in: ownerIds }, status: 'pending', purpose: 'sale' }).select('_id').limit(5000).lean();
      const have = await PropertyDocument.aggregate([
        { $match: { property: { $in: sales.map((p) => p._id) }, type: { $in: REQUIRED_DOCS.sale }, status: { $ne: 'rejected' } } },
        { $group: { _id: '$property', types: { $addToSet: '$type' } } },
      ]);
      const complete = new Set(have.filter((h) => h.types.length === REQUIRED_DOCS.sale.length).map((h) => String(h._id)));
      return { _id: { $in: sales.filter((p) => !complete.has(String(p._id))).map((p) => p._id) } };
    }
    default: return null;
  }
}

async function tellReviewers(listerUser, property, title, byName) {
  const reviewers = await reviewersFor(listerUser);
  await Notification.insertMany(reviewers.map((r) => ({
    user: r._id, kind: 'system', title: String(title).slice(0, 200), body: `By ${byName}.`,
    link: `/dashboard/admin/properties/${property._id}`, property: property._id,
  })));
}

const tellOwner = (property, title, body) => Notification.create({
  user: property.user, kind: 'system', title: String(title).slice(0, 200), body: body ? String(body).slice(0, 600) : undefined,
  link: `/dashboard/property/${property._id}/status`, property: property._id,
});

/** The same re-verification policy as an edit, for pictures added on their own. */
async function photosChanged(user, property) {
  if (user.role === 'admin') return;
  const live = !['pending', 'rejected'].includes(property.status);
  const update = {
    $inc: { 'verification.contentRevision': 1 },
    $set: { 'verification.locationStatus': 'pending', 'verification.legalStatus': 'pending', 'verification.ownershipStatus': 'pending' },
  };
  if (live) {
    Object.assign(update.$set, { status: 'pending', isVerified: false, 'verification.status': 'reverification_required', 'verification.submittedAt': new Date() });
    update.$unset = { reviewedBy: 1, reviewedAt: 1, reviewNote: 1, 'verification.approvedAt': 1, 'verification.checkedDocuments': 1, 'verification.checkedLocation': 1, 'verification.overrideReason': 1 };
    update.$push = historyPush(user, 'material_change', { from: property.status, to: 'pending', note: 'photos' });
  }
  const done = await Property.updateOne({ _id: property._id, status: property.status }, update);
  if (live && done.matchedCount) {
    await tellReviewers(user, property, `Live property edited — verify again: ${property.title}`, user.name)
      .catch((e) => console.error('[property] reviewers not notified:', e.message));
  }
}

module.exports = {
  photosChanged,
  MATERIAL_FIELDS, materialChanges, REQUIRED_DOCS, DOC_LABEL, requiredDocsFor, documentState, checklistFor, verificationBadge,
  QUEUES, queueFilter, tellReviewers, tellOwner,
};
