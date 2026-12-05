// A listing has four separate states. `status` is the stored switch that decides
// public visibility (and what every older record has); the others are read out
// of it together with the finer fields, so the two can never disagree.
//
//   availability   available · under-construction · sold · rented · paused · unavailable
//   verification   pending · in_review · reverification_required · approved · rejected
//   publishing     unpublished · published
//   microsite      not_created · draft · ready_to_publish · published · unpublished

// Never public. 'approved' has passed verification and waits for the lister to
// publish it: approval and publication are separate steps.
const UNLISTED = ['pending', 'rejected', 'approved'];
const NOT_APPROVED = ['pending', 'rejected'];
const AVAILABILITY = ['available', 'under-construction', 'sold', 'rented', 'paused', 'unavailable'];

const isListed = (p) => !!p && !UNLISTED.includes(p.status);

const statusForAvailability = (a) => ({ sold: 'sold', rented: 'rented', paused: 'inactive', unavailable: 'inactive' }[a] || 'active');

function availabilityOf(p) {
  if (p.status === 'sold' || p.status === 'rented') return p.status;
  if (p.status === 'inactive') return p.availability === 'unavailable' ? 'unavailable' : 'paused';
  if (p.status === 'active') return p.availability === 'under-construction' ? 'under-construction' : 'available';
  return p.availability || (p.possession === 'under-construction' ? 'under-construction' : 'available');
}

function verificationOf(p) {
  if (p.status === 'rejected') return 'rejected';
  if (p.status === 'pending') return p.verification?.status || 'pending';
  return 'approved';
}

const publishingOf = (p) => (isListed(p) ? 'published' : 'unpublished');

function micrositeStateOf(property, microsite) {
  if (!microsite) return 'not_created';
  if (microsite.status === 'published') return isListed(property) ? 'published' : 'unpublished';
  if (!isListed(property)) return 'draft';
  return microsite.publishedAt ? 'unpublished' : 'ready_to_publish';
}

const lifecycleOf = (p) => ({ availability: availabilityOf(p), verification: verificationOf(p), publishing: publishingOf(p) });

/** The `$push` that records one step in a listing's verification history. */
const historyPush = (user, action, { from, to, note } = {}) => ({
  'verification.history': {
    $each: [{ action, from, to, note: note ? String(note).slice(0, 1000) : undefined, by: user._id, byRole: user.role, at: new Date() }],
    $slice: -200,
  },
});

module.exports = {
  UNLISTED, NOT_APPROVED, AVAILABILITY, isListed, statusForAvailability,
  availabilityOf, verificationOf, publishingOf, micrositeStateOf, lifecycleOf, historyPush,
};
