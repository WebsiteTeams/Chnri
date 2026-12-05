// Keeps a project's verification honest: an approval covers the details the
// reviewer saw. Changing one of those details takes the project off the public
// site until it is reviewed again.
const Project = require('../models/Project');
const Notification = require('../models/Notification');
const { writeAudit } = require('./audit');
const { reviewersFor } = require('./staffScope');
const { HttpError } = require('../utils/helpers');

/** Legally relevant listing details (PUT /projects/:id). Anything not named
 *  here — tagline, description, amenities, photos, construction stage — can be
 *  edited without a new review. Documents and the verification form always
 *  count (see project.routes.js). */
const MATERIAL_FIELDS = [
  'name', 'projectType', 'city', 'locality', 'address', 'reraNo', 'configuration',
  'minPrice', 'maxPrice', 'minArea', 'maxArea', 'totalUnits', 'towers', 'possessionOn',
];

/** What only the verification form holds (PUT /projects/:id/verification-details). */
const VERIFICATION_FIELDS = [
  'reraPromoterName', 'surveyNumbers', 'village', 'taluk', 'district', 'landOwnershipType', 'landownerName',
];

// a review is approved or in progress; a change puts it back in the queue
const IN_REVIEW_OR_APPROVED = ['submitted', 'under_review', 'verified'];

const comparable = (v) => {
  if (v === undefined || v === null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).join(', ');
  return String(v).trim();
};

/** [{ field, from, to }] for each of `fields` that `update` would really change.
 *  Re-sending the stored value, as the edit form does, is not a change. */
function changesBetween(before, update, fields) {
  return fields
    .filter((f) => f in update && comparable(before[f]) !== comparable(update[f]))
    .map((f) => ({ field: f, from: comparable(before[f]) || null, to: comparable(update[f]) || null }));
}

/**
 * Writes `set` to a project. `changes` are the material differences it makes;
 * when someone other than an admin makes any on a project that has been
 * through submission, the project loses its approval, the old values are kept
 * in the audit log and the reviewers are told.
 *
 * The write only lands if the review state is still the one in `before`, so an
 * edit and an approval cannot cross each other.
 */
async function applyEdit(req, before, set, changes) {
  const tracked = changes.length > 0 && req.user.role !== 'admin' && before.verificationStatus !== 'not_submitted';
  const update = { ...set };
  let status = before.verificationStatus;
  if (tracked) {
    update.materialChangedAt = new Date();
    if (IN_REVIEW_OR_APPROVED.includes(status)) {
      status = 'submitted';
      Object.assign(update, { verificationStatus: status, reviewedBy: null, reviewedAt: null, reviewNote: null });
    }
  }
  if (changes.length) Object.assign(update, { aiSummary: null, aiSummaryAt: null, aiSummarySource: null });

  if (Object.keys(update).length) {
    const done = await Project.updateOne(
      { _id: before._id, verificationStatus: before.verificationStatus, materialChangedAt: before.materialChangedAt || null },
      { $set: update }
    );
    if (!done.matchedCount) throw new HttpError(409, 'This project changed while you were editing. Reload and try again.');
  }

  const lostApproval = before.verificationStatus === 'verified' && status !== 'verified';
  if (tracked) {
    await writeAudit(req, {
      targetUser: before.builder, project: before._id, action: 'project_material_change',
      previousStatus: before.verificationStatus, newStatus: status,
      reason: `${before.name}: ${changes.map((c) => c.field).join(', ')}`, changes,
    });
  }
  if (lostApproval) {
    const reviewers = await reviewersFor({ _id: before.builder, role: 'builder' });
    await Notification.insertMany(reviewers.map((r) => ({
      user: r._id, kind: 'system',
      title: `Verified project changed, review again: ${before.name}`.slice(0, 200),
      body: `Changed: ${changes.map((c) => c.field).join(', ')}`.slice(0, 600),
      link: `/dashboard/admin/projects/${before._id}/verification`,
    })));
  }

  return {
    reverification_required: lostApproval,
    verification_status: status,
    changed_fields: tracked ? changes.map((c) => c.field) : [],
  };
}

const tradingName = (u) => comparable(u.companyName) || comparable(u.name);

/** The promoter shown on a project is its builder's trading name, so changing
 *  that name sends each of their reviewed projects back too. */
async function builderRenamed(req, updated) {
  const from = tradingName(req.user);
  const to = tradingName(updated);
  if (from === to) return;
  const projects = await Project.find({ builder: req.user._id, verificationStatus: { $in: IN_REVIEW_OR_APPROVED } }).lean();
  for (const project of projects) {
    await applyEdit(req, project, {}, [{ field: 'builderIdentity', from, to }]);
  }
}

module.exports = { MATERIAL_FIELDS, VERIFICATION_FIELDS, changesBetween, applyEdit, builderRenamed };
