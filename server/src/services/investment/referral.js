// Referral rules: the status a consultant sees is worked out from the investor's
// consent and, once they enquire, from the enquiry itself, so it cannot go stale.
const ENQUIRY_TO_REFERRAL = {
  new: 'accepted', viewed: 'accepted', contacted: 'contacted', meeting_scheduled: 'meeting_scheduled', discussion: 'discussion', negotiation: 'discussion',
  agreement_pending: 'agreement_pending', agreement_signed: 'completed', investment_confirmed: 'completed', closed: 'rejected', rejected: 'rejected', cancelled: 'rejected',
};
const REFERRAL_STATUSES = ['referred', 'accepted', 'contacted', 'meeting_scheduled', 'discussion', 'agreement_pending', 'completed', 'rejected'];

function displayStatus(r, enquiryStatus) {
  if (r.status === 'pending') return 'referred';
  if (r.status === 'declined') return 'rejected';
  return (enquiryStatus && ENQUIRY_TO_REFERRAL[enquiryStatus]) || 'accepted';
}

// A consultant must not promise returns or misdescribe an opportunity.
const PROMISE = /\b(guarantee[ds]?|assured|risk[\s-]?free|sure[\s-]?shot|no[\s-]risk|certain(?:ly)?\s+profit|double your money|fixed profit)\b/i;
const promises = (text) => PROMISE.test(String(text || ''));

/** What the consultant sees: the opportunity, a status, and nothing of the investor's activity or amounts. */
function shapeForConsultant(r, enquiryStatus) {
  const accepted = r.status === 'accepted';
  return {
    id: String(r._id), status: displayStatus(r, enquiryStatus), invitedEmail: r.invitedEmail, note: r.note || null, createdAt: r.createdAt, updatedAt: r.updatedAt,
    opportunity: r.opportunity?.title ? { id: String(r.opportunity._id), title: r.opportunity.title, slug: r.opportunity.slug, status: r.opportunity.status } : null,
    investor: accepted && r.investor?.name ? { name: r.investor.name } : null, // named only once they have agreed
    consentAt: accepted ? r.consentAt : null,
    history: (r.history || []).filter((h) => h.byRole !== 'investor' || ['accepted', 'declined'].includes(h.event)).map((h) => ({ event: h.event, by: h.byRole, at: h.at })),
  };
}

const shapeForInvestor = (r) => ({
  id: String(r._id), status: r.status, note: r.note || null, createdAt: r.createdAt, consentAt: r.consentAt || null,
  consultant: r.consultant?.name ? { name: r.consultant.name } : null,
  opportunity: r.opportunity?.title ? { id: String(r.opportunity._id), title: r.opportunity.title, slug: r.opportunity.slug, status: r.opportunity.status } : null,
});

module.exports = { displayStatus, REFERRAL_STATUSES, promises, shapeForConsultant, shapeForInvestor };
