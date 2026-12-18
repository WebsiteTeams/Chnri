// Who may submit bank auction listings, and how many. The server decides:
// nothing the browser says about a plan is believed.
//
// A listing uses one unit of quota when it is first SUBMITTED. Starting a
// draft, editing it, being asked for corrections and resubmitting never use
// another. A listing that is REJECTED gives its unit back, once (the refund
// rule below). Every change is a row in QuotaTransaction with a unique key, so
// a repeated submit or a repeated refund finds its row already there and
// changes nothing, and two submissions racing for the last unit cannot both win.
const { SubscriptionPlan, UserSubscription, QuotaTransaction } = require('../models/Subscription');
const { HttpError } = require('../utils/helpers');

/** Who may submit. Reviewers (admin, employee) never submit; buyers are not listers. */
const SUBMIT_ROLES = ['owner', 'agent', 'builder', 'service'];
const refundOnRejection = () => process.env.BANK_AUCTION_REFUND_ON_REJECTION !== 'false';

const denied = (message, code) => Object.assign(new HttpError(403, message), { code });

const liveFilter = (userId, now = new Date()) => ({
  user: userId, status: 'ACTIVE', startsAt: { $lte: now }, endsAt: { $gt: now }, 'features.bankAuctionListings': true,
});

/** What this person may do right now, for the dashboard and for the checks below. */
async function entitlementOf(user) {
  const now = new Date();
  if (!SUBMIT_ROLES.includes(user.role)) return { eligible: false, code: 'ROLE_NOT_ALLOWED', reason: 'This account type cannot submit bank auction listings.' };
  if (user.status !== 'active') return { eligible: false, code: 'ACCOUNT_SUSPENDED', reason: 'Your account is suspended.' };
  if (user.approvalStatus !== 'approved') return { eligible: false, code: 'ACCOUNT_NOT_APPROVED', reason: 'Your account must be approved before you can submit listings.' };
  const subs = await UserSubscription.find(liveFilter(user._id, now)).populate('plan', 'name slug').sort({ endsAt: 1 }).lean();
  if (!subs.length) return { eligible: false, code: 'NO_SUBSCRIPTION', reason: 'You need an active plan that includes Bank Auction listings.' };
  const remaining = subs.reduce((sum, s) => sum + Math.max(0, s.bankAuctionQuota - s.bankAuctionUsed), 0);
  const view = subs.map((s) => ({ id: String(s._id), plan: s.plan?.name || 'Plan', quota: s.bankAuctionQuota, used: s.bankAuctionUsed, remaining: Math.max(0, s.bankAuctionQuota - s.bankAuctionUsed), endsAt: s.endsAt }));
  if (remaining < 1) return { eligible: false, code: 'QUOTA_EXHAUSTED', reason: 'Your plan has no Bank Auction listings left.', subscriptions: view, remaining: 0 };
  return { eligible: true, remaining, subscriptions: view };
}

/** Throws 403 unless this person may start or continue a submission. Uses nothing up. */
async function assertCanSubmit(user) {
  const e = await entitlementOf(user);
  if (!e.eligible) throw denied(e.reason, e.code);
  return e;
}

/**
 * Takes one unit for a listing. Safe to call twice for the same listing (the
 * second call changes nothing) and safe against two listings racing for the
 * last unit: the unit is claimed with one conditional update.
 */
async function reserveQuota(user, listingId) {
  const key = `reserve:${listingId}`;
  const already = await QuotaTransaction.findOne({ key }).lean();
  if (already) return { subscription: already.subscription, reserved: false };

  const candidates = await UserSubscription.find(liveFilter(user._id)).sort({ endsAt: 1 }).select('_id').lean();
  for (const c of candidates) {
    // claim the ledger key first: only one request can hold it
    try {
      await QuotaTransaction.create({ user: user._id, subscription: c._id, listing: listingId, type: 'RESERVE', amount: 1, key, reason: 'Listing submitted' });
    } catch (e) {
      if (e.code === 11000) { const t = await QuotaTransaction.findOne({ key }).lean(); return { subscription: t.subscription, reserved: false }; }
      throw e;
    }
    const taken = await UserSubscription.findOneAndUpdate(
      { _id: c._id, status: 'ACTIVE', $expr: { $lt: ['$bankAuctionUsed', '$bankAuctionQuota'] } },
      { $inc: { bankAuctionUsed: 1 } },
    );
    if (taken) return { subscription: c._id, reserved: true };
    await QuotaTransaction.deleteOne({ key }); // that plan was used up meanwhile: try the next
  }
  throw denied('Your plan has no Bank Auction listings left.', 'QUOTA_EXHAUSTED');
}

/** Puts a reserved unit back after a failed submission, before the listing was saved as submitted. */
async function releaseQuota(listingId) {
  const t = await QuotaTransaction.findOneAndDelete({ key: `reserve:${listingId}` });
  if (t) await UserSubscription.updateOne({ _id: t.subscription, bankAuctionUsed: { $gt: 0 } }, { $inc: { bankAuctionUsed: -1 } });
}

/** Gives the unit back when a listing is rejected. At most once per listing. */
async function refundQuota(listingId, reason = 'Listing rejected') {
  if (!refundOnRejection()) return false;
  const reserved = await QuotaTransaction.findOne({ key: `reserve:${listingId}` }).lean();
  if (!reserved) return false;
  try {
    await QuotaTransaction.create({ user: reserved.user, subscription: reserved.subscription, listing: listingId, type: 'REFUND', amount: -1, key: `refund:${listingId}`, reason });
  } catch (e) {
    if (e.code === 11000) return false; // already refunded
    throw e;
  }
  await UserSubscription.updateOne({ _id: reserved.subscription, bankAuctionUsed: { $gt: 0 } }, { $inc: { bankAuctionUsed: -1 } });
  return true;
}

/** Grants a plan to a person. The plan's terms are copied, so editing the plan later changes nobody. */
async function grantPlan({ userId, plan, grantedBy, endsAt, note }) {
  const now = new Date();
  return UserSubscription.create({
    user: userId, plan: plan._id, status: 'ACTIVE', startsAt: now,
    endsAt: endsAt || new Date(now.getTime() + plan.periodDays * 86400000),
    features: { bankAuctionListings: !!plan.features?.bankAuctionListings, videoStudio: !!plan.features?.videoStudio },
    videoQuota: plan.videoQuota || 0, videoUsed: 0,
    bankAuctionQuota: plan.bankAuctionQuota, bankAuctionUsed: 0, grantedBy, note,
  });
}

module.exports = { SUBMIT_ROLES, SubscriptionPlan, entitlementOf, assertCanSubmit, reserveQuota, releaseQuota, refundQuota, grantPlan, refundOnRejection };
