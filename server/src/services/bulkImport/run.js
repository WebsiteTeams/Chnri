// Creates what a confirmed import describes, one property group at a time.
// A group is saved whole or not at all: in a transaction where the database
// has them, otherwise by removing what was written. Until its last write a
// property carries importSource.complete = false, so a group interrupted by a
// crash is recognised and rebuilt on retry instead of duplicated.
const mongoose = require('mongoose');
const Property = require('../../models/Property');
const PropertyUnit = require('../../models/PropertyUnit');
const PropertyImport = require('../../models/PropertyImport');
const PriceHistory = require('../../models/PriceHistory');
const Notification = require('../../models/Notification');
const input = require('../propertyInput');
const units = require('../unitInput');
const { reviewersFor } = require('../staffScope');
const { parseTourEmbed } = require('../../utils/embed');
const { openText } = require('../../utils/fileCrypto');
const { makeSlug } = require('../../utils/helpers');

/** A running import that has not reported for this long has died. */
const STALE_AFTER = 2 * 60 * 1000;

// lets a test make a group fail half way
const hooks = { beforeUnits: null };

let transactions;
async function supportsTransactions() {
  if (transactions === undefined) {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    transactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
  }
  return transactions;
}

async function discard(propertyId) {
  await PropertyUnit.deleteMany({ property: propertyId });
  await PriceHistory.deleteMany({ property: propertyId });
  await Property.deleteOne({ _id: propertyId });
}

async function writeGroup(batch, user, group, session) {
  const d = input.createInput.parse(group.property); // checked again against today's rules
  const columns = input.toColumns(d, { type: d.property_type, purpose: d.purpose });
  const video = group.media.find((m) => m.kind === 'video');
  const tour = group.media.find((m) => m.kind === 'tour');
  const parsedTour = tour && parseTourEmbed(tour.url);
  if (video) columns.videoUrl = video.url;
  if (parsedTour) Object.assign(columns, { tourUrl: parsedTour.url, tourProvider: parsedTour.provider });
  if (columns['ownerInfo.name'] || columns['ownerInfo.jointOwnersEnc']) columns['ownerInfo.declaredAt'] = batch.confirmedAt;

  const options = session ? { session } : {};
  // Nothing in a file decides ownership, verification or publishing: the
  // signed-in account owns it and it starts under verification, admins too.
  const [property] = await Property.create([{
    ...input.nest(columns),
    user: user._id,
    slug: await makeSlug('properties', d.title),
    areaUnit: d.area_unit,
    priceNegotiable: d.price_negotiable || false,
    amenities: d.amenities || [],
    availability: ['available', 'under-construction'].includes(d.availability) ? d.availability : undefined,
    status: 'pending',
    submissionKey: group.fingerprint,
    importSource: { batch: batch._id, key: group.key, complete: false },
    verification: {
      checklist: true, status: 'pending', submittedAt: new Date(), contentRevision: 1,
      history: [{ action: 'submitted', to: 'pending', note: `Bulk import ${batch.reference}`, by: user._id, byRole: user.role }],
    },
  }], options);

  try {
    if (hooks.beforeUnits) await hooks.beforeUnits(group);
    const rows = group.units.map((u) => {
      const data = units.toUnit(units.createUnit.parse(u));
      const problem = units.unitProblems(data, d.purpose)[0];
      if (problem) throw new Error(`Unit ${data.unitNumber}: ${problem.message}`);
      return { ...data, property: property._id, createdBy: user._id, importBatch: batch._id };
    });
    if (rows.length) await PropertyUnit.insertMany(rows, options);
    await PriceHistory.create([{ property: property._id, price: d.price, alerted: true }], options);
    await Property.updateOne({ _id: property._id }, { $set: { 'importSource.complete': true } }, options);
  } catch (e) {
    if (!session) await discard(property._id);
    throw e;
  }
  return property._id;
}

async function createGroup(batch, user, group) {
  if (!(await supportsTransactions())) return writeGroup(batch, user, group, null);
  const session = await mongoose.startSession();
  try {
    let id;
    await session.withTransaction(async () => { id = await writeGroup(batch, user, group, session); });
    return id;
  } finally {
    await session.endSession();
  }
}

/** The photos and documents this group still needs uploaded. */
async function filesFor(propertyId, group) {
  const saved = await PropertyUnit.find({ property: propertyId }).select('unitKey').lean();
  const unitId = new Map(saved.map((u) => [u.unitKey, u._id]));
  return [
    ...group.media.filter((m) => m.kind === 'image').map((m) => ({
      kind: 'image', key: group.key, property: propertyId, unit: m.unitKey ? unitId.get(m.unitKey) : undefined,
      unitNumber: m.unitNumber, category: m.category, label: m.label, fileName: m.fileName, caption: m.caption, cover: m.cover,
    })),
    ...group.documents.map((doc) => ({
      kind: 'document', key: group.key, property: propertyId, category: doc.type, label: doc.label, fileName: doc.fileName, reference: doc.reference,
    })),
  ];
}

function explain(e) {
  if (e.code === 11000) return 'This conflicts with a record saved at the same moment. Retry the import.';
  if (e.name === 'ZodError') return e.issues[0]?.message || 'The data no longer passes validation.';
  return 'This property could not be saved. Nothing of it was kept; retry the import.';
}

async function importGroup(batch, user, group) {
  const base = { key: group.key, row: group.row, title: group.title };
  const existing = await Property.findOne({ user: user._id, submissionKey: group.fingerprint }).select('importSource').lean();
  if (existing) {
    if (existing.importSource?.complete === false) await discard(existing._id);
    else if (String(existing.importSource?.batch) !== String(batch._id)) {
      return { result: { ...base, status: 'skipped', property: existing._id, message: 'Already imported earlier; left unchanged.' }, files: [] };
    }
  }
  const id = existing && existing.importSource?.complete !== false ? existing._id : await createGroup(batch, user, group);
  return {
    result: { ...base, status: 'imported', property: id, units: await PropertyUnit.countDocuments({ property: id }) },
    files: await filesFor(id, group),
  };
}

/** Processes a batch that has just been claimed (status 'processing'). */
async function run(batchId, user) {
  const batch = await PropertyImport.findById(batchId).lean();
  const sealed = openText(batch.payload);
  if (!sealed) {
    await PropertyImport.updateOne({ _id: batchId }, { $set: { status: 'failed', completedAt: new Date() } });
    return;
  }
  const done = new Set(batch.results.filter((r) => r.status === 'imported').map((r) => r.key));
  const queue = JSON.parse(sealed).filter((g) => !done.has(g.key));
  let created = 0;

  for (const group of queue) {
    let outcome;
    try {
      outcome = await importGroup(batch, user, group);
      if (outcome.result.status === 'imported') created += 1;
    } catch (e) {
      console.error(`[import ${batch.reference}] row ${group.row} not saved:`, e.message);
      outcome = { result: { key: group.key, row: group.row, title: group.title, status: 'failed', message: explain(e) }, files: [] };
    }
    await PropertyImport.updateOne({ _id: batchId }, { $pull: { results: { key: group.key, row: group.row } } });
    await PropertyImport.updateOne({ _id: batchId }, {
      $push: { results: outcome.result, files: { $each: outcome.files } },
      $inc: { processed: 1 },
      $set: { heartbeatAt: new Date() },
    });
  }

  const after = await PropertyImport.findById(batchId).select('results').lean();
  const failed = after.results.filter((r) => r.status === 'failed').length;
  const imported = after.results.filter((r) => r.status === 'imported').length;
  const status = !failed ? 'completed' : imported ? 'partial' : 'failed';
  await PropertyImport.updateOne({ _id: batchId }, {
    $set: { status, completedAt: new Date() },
    ...(failed ? {} : { $unset: { payload: 1 } }),
  });

  if (created) {
    // one notice for the whole batch; the import is already saved either way
    try {
      const reviewers = await reviewersFor(user);
      await Notification.insertMany(reviewers.map((r) => ({
        user: r._id, kind: 'system', title: `${created} imported propert${created === 1 ? 'y' : 'ies'} to verify`,
        body: `Bulk import ${batch.reference} by ${user.name}.`, link: '/dashboard/admin/properties',
      })));
    } catch (e) {
      console.error('[import] reviewers not notified:', e.message);
    }
  }
}

module.exports = { run, hooks, STALE_AFTER };
