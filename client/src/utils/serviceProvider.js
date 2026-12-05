// Service providers: labels and the small rules the screens share. The server
// decides every permission and status; these only decide what to show.
export const DOC_LABEL = {
  pan: 'PAN card', coi_incorporation: 'Certificate of incorporation', gst_certificate: 'GST certificate',
  partnership_deed: 'Partnership deed', degree_certificate: 'Degree certificate',
  registration_certificate: 'Registration certificate', license_certificate: 'Licence certificate',
  membership_certificate: 'Membership certificate', cop_certificate: 'Certificate of Practice', other: 'Supporting document',
};
export const docLabel = (type, entityType) => (type === 'coi_incorporation' && entityType === 'proprietorship'
  ? 'Business registration document' : DOC_LABEL[type] || type);

export const TRACK_STATUS = {
  not_submitted: ['Not submitted', 'badge-outline'], submitted: ['Submitted', 'badge-blue'], under_review: ['Under review', 'badge-amber'],
  verified: ['Verified', 'badge-green'], rejected: ['Rejected', 'badge-red'], expired: ['Expired', 'badge-red'], reviewed: ['Reviewed', 'badge-blue'],
};

export const LIFECYCLE = {
  draft: ['Draft', 'badge-outline', 'Complete your application and submit it for review.'],
  submitted: ['Submitted', 'badge-blue', 'Your application is waiting for a reviewer.'],
  under_review: ['Under review', 'badge-amber', 'Your documents are being reviewed.'],
  verified: ['Checks complete', 'badge-blue', 'Your documents are checked. Final approval is pending.'],
  active: ['Approved', 'badge-green', 'You are an approved service provider and can publish services.'],
  rejected: ['Rejected', 'badge-red', 'Your application was not approved.'],
  resubmission_required: ['Resubmission required', 'badge-amber', 'Something needs to be corrected. Check the notes, then submit again.'],
  suspended: ['Suspended', 'badge-red', 'Your account is suspended.'],
  expired: ['Expired', 'badge-red', 'Your verification has expired and needs renewal.'],
};

export const REQUIREMENT_NOTE = {
  required: 'Required for your profession. Approval needs it to be verified.',
  optional: 'Optional for your profession. It does not hold up approval.',
  not_applicable: 'Not applicable to your profession.',
};

export const EDITABLE = ['draft', 'resubmission_required'];
const IDENTITY_TYPES = ['pan', 'coi_incorporation', 'gst_certificate', 'partnership_deed'];

export const currentDoc = (documents, type) => documents.find((d) => d.type === type && d.current !== false);

/** The identity and qualification upload controls for this business and profession. */
export function uploadSlots(rule, entityType, identityByEntity) {
  const applies = !!rule && rule.qualificationRequirement !== 'not_applicable';
  const identity = [...(identityByEntity?.[entityType] || ['pan']), ...(applies ? [] : ['other'])];
  const qualification = applies ? [...new Set([...rule.docTypes.filter((t) => !IDENTITY_TYPES.includes(t)), 'other'])] : [];
  return { identity, qualification };
}

export function identityReady(documents) {
  const current = documents.filter((d) => d.current !== false && IDENTITY_TYPES.includes(d.type));
  return current.length > 0 && current.every((d) => d.status !== 'rejected');
}

/** Required qualification documents that are missing or were rejected. */
export function missingQualification(documents, rule) {
  return (rule?.requiredDocTypes || []).filter((type) => {
    const doc = currentDoc(documents, type);
    return !doc || doc.status === 'rejected';
  });
}

/** Where a returning applicant should continue: the first step still needing them. */
export function resumeStep(profile, documents, rule) {
  if (!profile?.category) return 2;
  if (!profile.legalEntityName || profile.identityStatus === 'rejected' || !identityReady(documents)) return 3;
  const required = rule?.qualificationRequirement === 'required';
  if (required && (profile.qualificationStatus === 'rejected' || missingQualification(documents, rule).length)) return 4;
  return 5;
}

export const OFFERING_STATUS = { active: ['Published', 'badge-green'], inactive: ['Inactive', 'badge-outline'] };

export const PROFESSIONS = [
  ['architect', 'Architect'], ['civil_engineer', 'Civil / Structural Engineer'], ['contractor', 'Contractor'],
  ['chartered_accountant', 'Chartered Accountant'], ['advocate', 'Advocate / Legal Consultant'], ['surveyor', 'Surveyor'],
  ['valuer', 'Valuer'], ['pmc', 'Project Management Consultant'], ['interior_designer', 'Interior Designer'],
  ['property_management', 'Property Management Company'], ['facility_management', 'Facility Management Company'], ['other', 'Other'],
];

export const QUEUE_VIEWS = [
  ['all', 'All'], ['submitted', 'Submitted'], ['assigned', 'Assigned'], ['under_review', 'Under review'],
  ['resubmission_required', 'Resubmission required'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['draft', 'Drafts'],
];

const HISTORY = {
  service_assigned: 'Reviewer assigned', service_unassigned: 'Reviewer removed', service_claimed: 'Application claimed',
  service_priority: 'Priority changed', service_review_started: 'Review started', service_identity_review: 'Identity decision',
  service_qualification_review: 'Qualification decision', service_document_review: 'Document decision',
  service_provider_approve: 'Provider approved', service_provider_reject: 'Application rejected',
  service_provider_reopen: 'Application reopened', document_view: 'Document opened', document_reveal: 'ID number revealed',
  user_status: 'Account status changed', user_verify: 'Verified mark changed', user_verify_refused: 'Verified mark refused',
  service_status: 'Listing status changed', service_status_refused: 'Listing activation refused',
  service_edit: 'Listing edited by staff', service_delete: 'Listing deleted',
};
export const historyLabel = (action) => HISTORY[action] || String(action).replace(/_/g, ' ');
