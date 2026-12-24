// Enquiry rules and shapes: who may move an enquiry where, what each side sees.
const crypto = require('crypto');
const { InvestmentEnquiry, InvestmentProfile, ENQUIRY_ENDED } = require('../../models/Investment');
const { HttpError } = require('../../utils/helpers');

// Statuses each side may set by hand. `meeting_scheduled` follows a meeting being
// scheduled; `agreement_signed` and `investment_confirmed` follow verified
// agreement and payment records (later phases) and are never set from here.
const PROVIDER_TARGETS = ['contacted', 'discussion', 'negotiation', 'agreement_pending', 'rejected', 'closed'];
const LOCKED_FOR_MANUAL = ['agreement_signed', 'investment_confirmed'];
const CAN_CANCEL = (status) => !ENQUIRY_ENDED.includes(status) && !LOCKED_FOR_MANUAL.includes(status);

const newEnquiryId = () => `ENQ-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

/**
 * Moves an enquiry to `to`, once. The current status is part of the write, so
 * two parties acting at the same moment cannot both win. Returns the updated
 * document, or throws 409.
 */
async function move(enq, to, { user, role, note }) {
  const now = new Date();
  const set = { status: to, active: !ENQUIRY_ENDED.includes(to) };
  const updated = await InvestmentEnquiry.findOneAndUpdate(
    { _id: enq._id, status: enq.status },
    { $set: set, $push: { history: { from: enq.status, to, by: user._id, byRole: role, at: now, note: note || undefined } } },
    { new: true }
  );
  if (!updated) throw new HttpError(409, 'The enquiry changed while you were doing that. Reload and try again.');
  return updated;
}

const when = (d) => (d ? new Date(d) : null);
const shapeMeeting = (m) => ({ id: String(m._id), status: m.status, at: m.at, mode: m.mode, where: m.where || null, note: m.note || null, by: m.requestedByRole });
const shapeBase = (e) => ({
  id: String(e._id), enquiryId: e.enquiryId, status: e.status, active: e.active, amountPaise: e.amountPaise, preference: e.preference,
  durationMonths: e.durationMonths || null, message: e.message || null, shareContact: !!e.shareContact, createdAt: e.createdAt, updatedAt: e.updatedAt,
  history: (e.history || []).map((h) => ({ from: h.from, to: h.to, by: h.byRole, at: h.at, note: h.note || null })),
  messages: (e.messages || []).map((m) => ({ from: m.from, text: m.text, at: m.at })),
  meetings: (e.meetings || []).map(shapeMeeting),
});
const oppSummary = (o) => o && ({ id: String(o._id), slug: o.slug, title: o.title, projectName: o.projectName, city: o.city, status: o.status, model: o.terms?.model, minInvestmentPaise: o.minInvestmentPaise, maxInvestmentPaise: o.maxInvestmentPaise });

/** What the investor sees: their own enquiry, the listing and its provider's name. Never the provider's private notes. */
const shapeForInvestor = (e) => ({
  ...shapeBase(e), opportunity: oppSummary(e.opportunity),
  provider: e.provider?.name ? { name: e.provider.name, companyName: e.provider.companyName || null } : null,
});

/**
 * What the provider sees: the investor's name and investing profile, and their
 * phone and email only if they consented on this enquiry. Never KYC papers.
 */
function shapeForProvider(e, profile) {
  const inv = e.investor || {};
  return {
    ...shapeBase(e), opportunity: oppSummary(e.opportunity),
    notes: (e.notes || []).map((n) => ({ text: n.text, at: n.at })),
    investor: {
      name: inv.name, city: profile?.investor?.city || null, investorType: profile?.investor?.investorType || null, occupation: profile?.investor?.occupation || null,
      ...(e.shareContact ? { email: inv.email, phone: inv.phone } : {}),
    },
  };
}

async function profilesOf(userIds) {
  const rows = await InvestmentProfile.find({ user: { $in: userIds } }).select('user investor').lean();
  return new Map(rows.map((p) => [String(p.user), p]));
}

module.exports = { PROVIDER_TARGETS, CAN_CANCEL, newEnquiryId, move, when, shapeForInvestor, shapeForProvider, shapeMeeting, profilesOf };
