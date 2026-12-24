// The figures behind each role's dashboard. Everything is counted from the
// caller's own records; nothing is taken from the request. Money that has not
// been recorded yet is shown as not recorded, never as zero received.
// Mounted at /api/investments/dashboard.
const router = require('express').Router();
const { InvestmentTransaction, InvestmentReturnRecord, InvestmentOpportunity, InvestmentEnquiry, InvestmentAgreement, InvestmentReferral, InvestmentDocument } = require('../models/Investment');
const Notification = require('../models/Notification');
const core = require('../services/investment/core');
const A = require('../services/investment/agreement');
const E = require('../services/investment/enquiry');
const R = require('../services/investment/referral');
const { calculate } = require('../services/investment/engine');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/helpers');

router.use(requireAuth, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const count = (rows, key = '_id') => Object.fromEntries(rows.map((r) => [r[key], r.n]));
const group = (Model, match, by = '$status') => Model.aggregate([{ $match: match }, { $group: { _id: by, n: { $sum: 1 } } }]).then((r) => count(r));
const sum = (obj, keys) => keys.reduce((n, k) => n + (obj[k] || 0), 0);
const IN_TALKS = ['contacted', 'meeting_scheduled', 'discussion', 'negotiation', 'agreement_pending'];
const SIGNED = ['signed', 'active', 'completed'];
const sumAmount = async (Model, match, field) => ((await Model.aggregate([{ $match: match }, { $group: { _id: null, n: { $sum: `$${field}` } } }]))[0]?.n) || 0;

/** The contractual estimate for fixed-return agreements only; other models have no estimate until figures exist. */
function expectedFixed(agreements) {
  let total = 0n; let counted = 0;
  for (const a of agreements) {
    if (a.current?.terms?.model !== 'fixed_return') continue;
    try { total += BigInt(calculate('fixed_return', A.fixedInputs(a.current)).returnPaise); counted += 1; } catch { /* incomplete record */ }
  }
  return { expectedPaise: String(total), counted };
}
const NOT_RECORDED = 'Only returns the provider has recorded and you have verified count as received. Estimates are not payments.';

/** What was actually paid in and out, from verified records only; pending is recorded but not yet verified. */
async function ledgerFigures(match) {
  const rows = await InvestmentTransaction.aggregate([{ $match: { ...match, status: { $in: ['recorded', 'verified'] } } }, { $group: { _id: { k: '$kind', s: '$status' }, n: { $sum: '$amountPaise' } } }]);
  const get = (kinds, status) => rows.filter((r) => kinds.includes(r._id.k) && r._id.s === status).reduce((n, r) => n + r.n, 0);
  const due = await InvestmentReturnRecord.aggregate([{ $match: { ...match, status: 'open' } }, { $group: { _id: null, n: { $sum: '$duePaise' } } }]);
  const out = ['return', 'repayment'];
  const dueTotal = due[0]?.n || 0; const got = get(out, 'verified');
  return { investedPaise: get(['investment'], 'verified'), investmentPendingPaise: get(['investment'], 'recorded'),
    returnsDuePaise: dueTotal, returnsReceivedPaise: got, returnsPendingPaise: get(out, 'recorded'), returnsOutstandingPaise: Math.max(0, dueTotal - got) };
}

router.get('/investor', core.requireInvestmentRole('investor'), asyncHandler(async (req, res) => {
  const me = req.user._id;
  const [enq, agr, recentEnq, recentAgr, signed, pendingReferrals, notices] = await Promise.all([
    group(InvestmentEnquiry, { investor: me }), group(InvestmentAgreement, { investor: me }),
    InvestmentEnquiry.find({ investor: me }).sort({ createdAt: -1 }).limit(5).populate('opportunity', 'title projectName slug status terms minInvestmentPaise maxInvestmentPaise').populate('provider', 'name companyName').lean(),
    InvestmentAgreement.find({ investor: me, status: { $in: ['sent_for_signature', ...SIGNED] } }).sort({ updatedAt: -1 }).limit(5).populate('opportunity', 'title slug').populate('provider', 'name companyName').lean(),
    InvestmentAgreement.find({ investor: me, status: { $in: SIGNED } }).limit(200).lean(),
    InvestmentReferral.countDocuments({ investor: me, status: 'pending' }),
    Notification.find({ user: me, kind: 'investment' }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);
  const agreedPaise = signed.reduce((n, a) => n + (a.current?.amountPaise || 0), 0);
  res.json({ data: {
    cards: {
      activeInvestments: signed.filter((a) => ['signed', 'active'].includes(a.status)).length,
      agreedAmountPaise: agreedPaise, // what signed agreements say, not money received by anyone
      openEnquiries: await InvestmentEnquiry.countDocuments({ investor: me, active: true }),
      agreementsAwaitingSignature: agr.sent_for_signature || 0, pendingReferrals,
    },
    returns: { ...expectedFixed(signed), ...(await ledgerFigures({ investor: me })), recorded: true, note: NOT_RECORDED },
    enquiriesByStatus: enq, agreementsByStatus: agr,
    recentEnquiries: recentEnq.map(E.shapeForInvestor),
    recentAgreements: recentAgr.map((a) => A.shape(a, { side: 'investor' })),
    notifications: notices.map((n) => ({ id: String(n._id), title: n.title, body: n.body, link: n.link, at: n.createdAt, read: !!n.readAt })),
  } });
}));

router.get('/provider', core.requireInvestmentRole('provider'), asyncHandler(async (req, res) => {
  const me = req.user._id;
  const eightWeeks = new Date(Date.now() - 8 * 7 * 24 * 3600 * 1000);
  const [opps, enq, agr, interestPaise, weekly, perEnq, perAgr, recentOpps, pendingDocs] = await Promise.all([
    group(InvestmentOpportunity, { provider: me }), group(InvestmentEnquiry, { provider: me }), group(InvestmentAgreement, { provider: me }),
    sumAmount(InvestmentEnquiry, { provider: me, active: true }, 'amountPaise'),
    InvestmentEnquiry.aggregate([{ $match: { provider: me, createdAt: { $gte: eightWeeks } } }, { $group: { _id: { $dateTrunc: { date: '$createdAt', unit: 'week', startOfWeek: 'monday' } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    InvestmentEnquiry.aggregate([{ $match: { provider: me } }, { $group: { _id: '$opportunity', n: { $sum: 1 }, interest: { $sum: { $cond: ['$active', '$amountPaise', 0] } } } }]),
    InvestmentAgreement.aggregate([{ $match: { provider: me, status: { $in: SIGNED } } }, { $group: { _id: '$opportunity', n: { $sum: 1 }, agreed: { $sum: '$current.amountPaise' } } }]),
    InvestmentOpportunity.find({ provider: me }).sort({ updatedAt: -1 }).limit(50).select('title projectName status totalInvestmentPaise').lean(),
    InvestmentDocument.countDocuments({ owner: me, scope: 'opportunity', status: 'submitted' }),
  ]);
  const e = new Map(perEnq.map((r) => [String(r._id), r])); const g = new Map(perAgr.map((r) => [String(r._id), r]));
  res.json({ data: {
    cards: {
      totalOpportunities: sum(opps, Object.keys(opps)), published: opps.published || 0, pendingApproval: sum(opps, ['submitted', 'under_review']),
      totalEnquiries: sum(enq, Object.keys(enq)), newEnquiries: enq.new || 0, activeDiscussions: sum(enq, IN_TALKS), agreementsSigned: sum(agr, SIGNED),
      agreementsInProgress: sum(agr, ['draft', 'pending_review', 'sent_for_signature']), totalInterestPaise: interestPaise, documentsUnderReview: pendingDocs,
    },
    opportunitiesByStatus: opps, enquiriesByStatus: enq, agreementsByStatus: agr,
    perOpportunity: recentOpps.map((o) => ({
      id: String(o._id), title: o.title || o.projectName, status: o.status, seekingPaise: o.totalInvestmentPaise,
      enquiries: e.get(String(o._id))?.n || 0, interestPaise: e.get(String(o._id))?.interest || 0, agreementsSigned: g.get(String(o._id))?.n || 0, agreedPaise: g.get(String(o._id))?.agreed || 0,
    })),
    weekly: weekly.map((w) => ({ weekStart: w._id, enquiries: w.n })),
  } });
}));

router.get('/consultant', core.requireInvestmentRole('consultant'), asyncHandler(async (req, res) => {
  const rows = await InvestmentReferral.find({ consultant: req.user._id }).sort({ createdAt: -1 }).limit(500).select('status enquiry').lean();
  const enq = await InvestmentEnquiry.find({ _id: { $in: rows.map((r) => r.enquiry).filter(Boolean) } }).select('status').lean();
  const st = new Map(enq.map((x) => [String(x._id), x.status]));
  const by = {};
  for (const r of rows) { const s = R.displayStatus(r, r.enquiry && st.get(String(r.enquiry))); by[s] = (by[s] || 0) + 1; }
  const settings = await core.getSettings();
  res.json({ data: {
    cards: { totalReferrals: rows.length, awaitingInvestor: by.referred || 0, accepted: rows.length - (by.referred || 0) - (by.rejected || 0) , inProgress: sum(by, ['contacted', 'meeting_scheduled', 'discussion', 'agreement_pending']), completed: by.completed || 0, declined: by.rejected || 0 },
    referralsByStatus: by,
    commission: { enabled: !!settings.flags?.consultantCommissions, note: settings.flags?.consultantCommissions ? 'Commission records appear here where a lawful written arrangement exists.' : 'Commission records are switched off. They are enabled only where a lawful written commission arrangement exists.' },
  } });
}));

module.exports = router;
