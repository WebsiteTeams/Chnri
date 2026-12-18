// Turns the checked rows of a batch into listings, safely:
//  - rows are claimed one at a time, so two runs (a double click, a retry while
//    a run is still going) cannot import the same row twice;
//  - a row's listing id is fixed when it is first claimed and the listing
//    carries its batch and row number under a unique index, so a crash between
//    two steps is finished, not repeated, by the next run;
//  - quota is taken through the existing ledger, one unit per listing, and given
//    back if the listing could not be saved;
//  - every listing is saved awaiting verification and unpublished: nothing here
//    publishes or approves anything.
const mongoose = require('mongoose');
const { BankAuctionImport, BankAuctionImportRow } = require('../../models/BankAuctionImport');
const { BankAuctionProperty } = require('../../models/BankAuction');
const subscription = require('../subscription');
const input = require('../bankAuction/input');
const wf = require('../bankAuction/workflow');
const { applyDates } = require('../bankAuction/lifecycle');
const fields = require('./fields');
const { settle, totalsOf } = require('./batch');

const CHUNK = 25;
const STALE_AFTER = 2 * 60 * 1000; // a run that has not reported for this long is taken to have stopped

const SUBMITTER_BY_ROLE = { owner: 'PROPERTY_OWNER', builder: 'PROPERTY_OWNER', agent: 'AGENT', service: 'BROKER' };

const refusal = (e) => (e.code === 'QUOTA_EXHAUSTED' ? 'Your plan has no Bank Auction listings left. Retry after adding quota.'
  : e.status === 403 && e.message ? e.message : null);

async function importRow(rowId, batch, user) {
  const claimed = await BankAuctionImportRow.findOneAndUpdate(
    { _id: rowId, status: { $in: ['valid', 'failed'] } },
    { $set: { status: 'importing', message: undefined } }, { new: true },
  );
  if (!claimed) return null; // another run has it, or it is no longer importable
  const listingId = claimed.listingId || new mongoose.Types.ObjectId();
  if (!claimed.listingId) await BankAuctionImportRow.updateOne({ _id: claimed._id }, { $set: { listingId } });
  const done = (set) => BankAuctionImportRow.updateOne({ _id: claimed._id }, { $set: set });

  // an earlier run saved this row's listing and stopped before saying so
  const prior = await BankAuctionProperty.findOne({ 'importMeta.batch': batch._id, 'importMeta.row': claimed.row }).select('_id').lean();
  if (prior) { await done({ status: 'imported', listing: prior._id, importedAt: new Date() }); return 'imported'; }

  // judged again here: what is saved is what the server checks now, never what an earlier page said
  const v = fields.evaluate(claimed.values);
  if (v.errors.length) { await done({ status: 'invalid', problems: v.errors, message: 'Held back: the row no longer passes the checks' }); return 'invalid'; }
  if (v.dedupeKey) {
    const twin = await BankAuctionProperty.findOne({ dedupeKey: v.dedupeKey, _id: { $ne: listingId }, submittedAt: { $exists: true }, verificationStatus: { $ne: 'REJECTED' } }).select('property.title').lean();
    if (twin) { await done({ status: 'duplicate', duplicate: { kind: 'existing', listing: twin._id, title: twin.property?.title }, message: 'Skipped: this auction was listed meanwhile' }); return 'duplicate'; }
  }

  let reservation;
  try { reservation = await subscription.reserveQuota(user, listingId); } catch (e) {
    await done({ status: 'failed', message: refusal(e) || `Could not use a listing from your plan: ${e.message}` }); return 'failed';
  }
  try {
    const now = new Date();
    const l = new BankAuctionProperty({
      _id: listingId, submittedBy: user._id, publicationStatus: 'UNPUBLISHED', verificationStatus: 'PENDING', submittedAt: now, dedupeKey: v.dedupeKey,
    });
    l.set('quota.subscription', reservation.subscription);
    l.set('quota.reservedAt', now);
    l.set('submitter.type', SUBMITTER_BY_ROLE[user.role]);
    l.set('submitter.contactName', user.name);
    l.set('submitter.email', user.email);
    if (/^[0-9]{10}$/.test(user.phone || '')) l.set('submitter.mobileNumber', user.phone);
    for (const [path, value] of Object.entries(input.toPaths(v.patch, v.patch.property?.category))) l.set(path, value);
    l.set('importMeta', {
      batch: batch._id, reference: batch.reference, row: claimed.row, documentUrls: v.meta.documentUrls, imageFiles: v.meta.imageFiles, notes: v.meta.notes,
      inspectionTime: v.meta.inspectionTime, contactPerson: v.meta.contactPerson, contactNumber: v.meta.contactNumber, contactEmail: v.meta.contactEmail,
    });
    applyDates(l);
    if (l.bank?.name) l.bank.bank = await wf.upsertBank(l.bank.name);
    await l.save();
    await wf.logAction(l, user, 'IMPORTED', { to: 'PENDING', note: `Imported from ${batch.reference}, row ${claimed.row}. Waiting for verification.` });
    await done({ status: 'imported', listing: l._id, importedAt: new Date(), message: undefined });
    return 'imported';
  } catch (e) {
    if (e.code === 11000 && /importMeta/.test(e.message)) { // saved by a run that just crashed
      const same = await BankAuctionProperty.findOne({ 'importMeta.batch': batch._id, 'importMeta.row': claimed.row }).select('_id').lean();
      if (same) { await done({ status: 'imported', listing: same._id, importedAt: new Date() }); return 'imported'; }
    }
    await subscription.releaseQuota(listingId).catch(() => {}); // no listing was saved, so the unit goes back
    await done({ status: 'failed', message: e.code === 11000 ? 'Could not save: a listing with these details already exists' : 'Could not save this row. Try again.' });
    console.error(`[bank-auction import ${batch.reference}] row ${claimed.row}:`, e.message);
    return 'failed';
  }
}

/** Imports every valid or previously failed row of a batch, a chunk at a time. Never throws for a bad row. */
async function run(batchId, user) {
  const batch = await BankAuctionImport.findById(batchId);
  const ids = (await BankAuctionImportRow.find({ batch: batchId, status: { $in: ['valid', 'failed'] } }).sort({ row: 1 }).select('_id').lean()).map((r) => r._id);
  let processed = 0;
  for (let i = 0; i < ids.length; i += CHUNK) {
    for (const id of ids.slice(i, i + CHUNK)) { await importRow(id, batch, user); processed += 1; }
    await BankAuctionImport.updateOne({ _id: batchId }, { $set: { processed, heartbeatAt: new Date() } });
  }
  const totals = await totalsOf(batchId);
  const status = totals.failed === 0 && totals.valid === 0 ? 'completed' : totals.imported ? 'partial' : 'failed';
  await BankAuctionImport.updateOne({ _id: batchId }, { $set: { status, completedAt: new Date(), heartbeatAt: new Date() } });
  if (totals.imported) {
    await wf.notifyAdmins('Bank auction listings imported', `${totals.imported} listing${totals.imported === 1 ? '' : 's'} imported from ${batch.fileName} (${batch.reference}) and waiting for verification.`, `/dashboard/admin/bank-auction-imports/${batchId}`);
  }
  return { status, totals };
}

/**
 * Rows a stopped run left half way ('importing') go back to the queue. Only
 * done when no run is going: a live run reports every few rows.
 */
async function releaseStuck(batch) {
  const live = batch.status === 'processing' && Date.now() - new Date(batch.heartbeatAt || batch.confirmedAt || 0).getTime() <= STALE_AFTER;
  if (live) return 0;
  const r = await BankAuctionImportRow.updateMany({ batch: batch._id, status: 'importing' }, { $set: { status: 'valid' } });
  return r.modifiedCount;
}

/** Decides whether a batch may be started now: first time, or a retry of what is left. */
async function claim(batch, validCount) {
  return BankAuctionImport.findOneAndUpdate(
    { _id: batch._id, $or: [{ status: { $in: ['validated', 'partial', 'failed'] } }, { status: 'processing', heartbeatAt: { $lt: new Date(Date.now() - STALE_AFTER) } }] },
    { $set: { status: 'processing', heartbeatAt: new Date(), confirmedAt: batch.confirmedAt || new Date(), processed: 0, toProcess: validCount }, $inc: { attempts: 1 } },
    { new: true },
  );
}

module.exports = { run, claim, releaseStuck, importRow, STALE_AFTER, settle };
