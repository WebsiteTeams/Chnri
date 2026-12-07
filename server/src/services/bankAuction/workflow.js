// Steps that both the submitter's routes and the reviewer's routes use.
const slugify = require('slugify');
const { BankAuctionProperty, Bank, AdminVerificationLog, AuctionDocument } = require('../../models/BankAuction');
const User = require('../../models/User');
const { notify } = require('../notify');
const { norm } = require('./input');

/** One line in a listing's verification history. */
function logAction(listing, actor, action, { from, to, note, changes } = {}) {
  return AdminVerificationLog.create({
    listing: listing._id || listing, actor: actor?._id, actorRole: actor?.role, action, fromStatus: from, toStatus: to,
    note: note ? String(note).slice(0, 1000) : undefined, changes,
  });
}

/** Tell every administrator something needs them. A failed notice never fails the action that caused it. */
async function notifyAdmins(title, body, link) {
  try {
    const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
    await Promise.all(admins.map((a) => notify({ user_id: a._id, kind: 'system', title: title.slice(0, 200), body, link })));
  } catch (e) { console.error('[bank-auction] could not notify administrators:', e.message); }
}

async function notifyUser(userId, title, body, link) {
  try { await notify({ user_id: userId, kind: 'system', title: title.slice(0, 200), body, link }); }
  catch (e) { console.error('[bank-auction] could not notify the submitter:', e.message); }
}

/** The bank master list gets each bank once, however it was capitalised. Returns the Bank id. */
async function upsertBank(name) {
  const key = norm(name);
  if (!key) return undefined;
  const bank = await Bank.findOneAndUpdate({ key }, { $setOnInsert: { name: String(name).trim(), key } }, { upsert: true, new: true }).catch(async (e) => {
    if (e.code === 11000) return Bank.findOne({ key });
    throw e;
  });
  return bank?._id;
}

/** A readable, unique address for the public page. */
async function makeAuctionSlug(listing) {
  const p = listing.property || {};
  const base = slugify([p.title, p.city, listing.bank?.name].filter(Boolean).join(' '), { lower: true, strict: true }).slice(0, 150) || 'bank-auction-property';
  let slug = base;
  for (let n = 2; await BankAuctionProperty.exists({ slug, _id: { $ne: listing._id } }); n += 1) slug = `${base}-${n}`;
  return slug;
}

/** The listing as the public last saw it, kept for the audit trail while a re-verification is pending. */
const snapshotOf = (listing) => ({
  at: new Date(), version: listing.approvedVersion,
  bank: listing.bank, auction: listing.auction, property: listing.property, financial: listing.financial, legal: listing.legal,
});

/**
 * An approved listing whose important details changed goes back to verification
 * and comes off the public site: the new details are never shown before an
 * administrator has approved them. The old approved version is kept internally.
 */
function sendBackForVerification(listing, before) {
  listing.approvedSnapshot = snapshotOf({ ...before, approvedVersion: listing.approvedVersion });
  listing.verificationStatus = 'PENDING';
  listing.publicationStatus = 'UNPUBLISHED';
  listing.submittedAt = new Date();
  listing.publishedAt = undefined;
}

async function currentDocs(listingId) {
  return AuctionDocument.find({ listing: listingId, current: true }).sort({ createdAt: 1 }).lean();
}

module.exports = { logAction, notifyAdmins, notifyUser, upsertBank, makeAuctionSlug, snapshotOf, sendBackForVerification, currentDocs };
