// Labels for a listing's four separate states.
export const AVAILABILITY_LABEL = {
  available: ['Available', 'badge-green'], 'under-construction': ['Under construction', 'badge-blue'], sold: ['Sold', 'badge-navy'],
  rented: ['Rented', 'badge-blue'], paused: ['Paused', 'badge-outline'], unavailable: ['Unavailable', 'badge-outline'],
};
export const VERIFICATION_LABEL = {
  not_submitted: ['Not submitted', 'badge-outline'], pending: ['Under Admin Verification', 'badge-amber'], in_review: ['In review', 'badge-amber'],
  approved: ['Verification approved', 'badge-green'], rejected: ['Rejected', 'badge-red'], reverification_required: ['Re-verification required', 'badge-amber'],
};
export const PUBLISHING_LABEL = {
  draft: ['Draft', 'badge-outline'], unpublished: ['Not public', 'badge-outline'], published: ['Public', 'badge-green'], archived: ['Archived', 'badge-outline'],
};
export const MICROSITE_LABEL = {
  not_created: ['No microsite', 'badge-outline'], draft: ['Microsite draft', 'badge-blue'], ready_to_publish: ['Microsite ready to publish', 'badge-gold'],
  published: ['Microsite published', 'badge-green'], unpublished: ['Microsite unpublished', 'badge-outline'],
};

export const reference = (id) => `RNI-${String(id).slice(-8).toUpperCase()}`;

export const HISTORY_LABEL = {
  submitted: 'Submitted for verification', resubmitted: 'Resubmitted', material_change: 'Reviewed details changed',
  information_requested: 'More information requested', information_provided: 'Information provided', reviewer_assigned: 'Reviewer assigned',
  reviewer_removed: 'Reviewer removed', check_recorded: 'Check recorded', document_uploaded: 'Document uploaded', document_removed: 'Document removed',
  document_under_review: 'Document under review', document_verified: 'Document verified', document_rejected: 'Document rejected',
  units_changed: 'Units changed', approved: 'Approved', approved_with_override: 'Approved by administrator', rejected: 'Rejected', reopened: 'Review reopened', published: 'Listing published',
};

/** Where the listing is on its way to the public. */
export function timeline(verification, microsite, publishing) {
  const rejected = verification === 'rejected';
  const approved = verification === 'approved';
  const listed = approved && publishing === 'published';
  return [
    { label: 'Submitted', state: 'done' },
    { label: rejected ? 'Rejected' : 'Admin verification', state: approved ? 'done' : rejected ? 'bad' : 'now' },
    { label: 'Listing public', state: listed ? 'done' : approved ? 'now' : 'todo' },
    { label: 'Microsite published', state: microsite === 'published' ? 'done' : listed ? 'now' : 'todo' },
  ];
}
