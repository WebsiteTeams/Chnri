// Settings, audit, eligibility and the permission middleware every later
// Investment route builds on. Nothing here trusts the request body for who the
// caller is or what they may do: it is read from the signed-in user and the
// stored profile.
const { InvestmentProfile, InvestmentSettings, InvestmentAuditLog, ROLES } = require('../../models/Investment');
const { HttpError } = require('../../utils/helpers');

const DEFAULT_DISCLAIMER = [
  'RNI Real Estates lists investment opportunities posted by property owners, builders and developers. RNI is not a fund manager, investment adviser, securities platform, deposit-taking service or crowdfunding platform, and does not hold, pool or distribute investor money.',
  'Real estate investments carry risk, including the loss of some or all of the amount invested. Any return shown is an estimate or a term the provider proposes, not a guarantee, and may not be paid.',
  'RNI verification checks only that a listing has the documents the provider submitted. It is not a guarantee of title, approvals, financial performance, safety or returns. Investors and providers must do their own due diligence and take independent legal and financial advice before signing anything.',
].join('\n\n');

async function getSettings() {
  const found = await InvestmentSettings.findOne({ key: 'default' }).lean();
  if (found) return found;
  try {
    return (await InvestmentSettings.create({ key: 'default', disclaimer: DEFAULT_DISCLAIMER })).toObject();
  } catch (e) {
    if (e.code === 11000) return InvestmentSettings.findOne({ key: 'default' }).lean(); // lost a race with another request
    throw e;
  }
}

/** Records who did what. Never fails the request it describes. */
async function audit(user, entry) {
  try {
    await InvestmentAuditLog.create({ actor: user?._id, actorRole: user?.role, ...entry });
  } catch (e) {
    console.error('[investment audit] could not write entry:', e.message);
  }
}

const STAFF = ['admin', 'employee', 'telecaller'];
/** Who may apply for each role, from the account they already have. */
function eligibility(user) {
  const approved = user.approvalStatus === 'approved' && user.status === 'active';
  return {
    investor: approved && !STAFF.includes(user.role) ? { ok: true } : { ok: false, why: 'Staff accounts and accounts awaiting approval cannot invest' },
    provider: approved && ['builder', 'owner'].includes(user.role) ? { ok: true } : { ok: false, why: 'Only approved builder and property owner accounts can offer investments' },
    consultant: approved && user.role === 'agent' ? { ok: true } : { ok: false, why: 'Only approved agent accounts can apply as investment consultants' },
  };
}

async function profileFor(userId, { create = false } = {}) {
  const found = await InvestmentProfile.findOne({ user: userId });
  if (found || !create) return found;
  try { return await InvestmentProfile.create({ user: userId }); } catch (e) {
    if (e.code === 11000) return InvestmentProfile.findOne({ user: userId });
    throw e;
  }
}

/**
 * Route guard: the caller must be signed in (requireAuth first) and hold an
 * APPROVED profile for `role`. Leaves the profile on `req.investmentProfile`.
 */
const requireInvestmentRole = (role) => {
  if (!ROLES.includes(role)) throw new Error(`unknown investment role ${role}`);
  return async (req, res, next) => {
    try {
      const profile = await profileFor(req.user._id);
      const status = profile?.roles?.[role]?.status || 'none';
      if (status !== 'approved') {
        return res.status(403).json({ code: 'INVESTMENT_ROLE_REQUIRED', role, status, message: `Your ${role} profile is not approved yet` });
      }
      req.investmentProfile = profile;
      return next();
    } catch (e) { return next(e); }
  };
};

/** Shapes a profile for its owner or an admin. Never exposes more than the schema holds. */
function shapeProfile(p) {
  if (!p) return { roles: Object.fromEntries(ROLES.map((r) => [r, { status: 'none' }])) };
  const o = p.toObject ? p.toObject() : p;
  const roles = {};
  for (const r of ROLES) {
    const x = o.roles?.[r] || {};
    roles[r] = { status: x.status || 'none', appliedAt: x.appliedAt, decidedAt: x.decidedAt, reason: x.reason, consentVersion: x.consentVersion };
  }
  return { id: String(o._id), roles, investor: o.investor || {}, provider: o.provider || {}, consultant: o.consultant || {} };
}

module.exports = { DEFAULT_DISCLAIMER, getSettings, audit, eligibility, profileFor, requireInvestmentRole, shapeProfile, HttpError };
