// Creates what a confirmed import describes, one property group at a time.
// A group is saved whole or not at all: in a transaction where the database
// has them, otherwise by removing what was written. Until its last write a
// property carries importSource.complete = false, so a group interrupted by a
// crash is recognised and rebuilt on retry instead of duplicated.
const mongoose = require('mongoose');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Property = require('../../models/Property');
const PropertyImage = require('../../models/PropertyImage');
const PropertyDocument = require('../../models/PropertyDocument');
const PropertyUnit = require('../../models/PropertyUnit');
const { unitKey } = require('../../models/PropertyUnit');
const PropertyImport = require('../../models/PropertyImport');
const PriceHistory = require('../../models/PriceHistory');
const Notification = require('../../models/Notification');
const input = require('../propertyInput');
const units = require('../unitInput');
const { reviewersFor } = require('../staffScope');
const { parseTourEmbed } = require('../../utils/embed');
const { openText, saveDocument } = require('../../utils/fileCrypto');
const store = require('../../utils/fileStore');
const { openArchive } = require('../importArchive/zip');
const originals = require('../importArchive/originals');
const { baseName } = require('../importArchive/match');
const { DOC_LABEL } = require('../propertyVerification');
const { historyPush } = require('../propertyLifecycle');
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

const storedName = (url) => String(url).split('/uploads/')[1];
const removeFiles = (images, documents) => Promise.all([
  ...images.map((url) => storedName(url) && store.remove(store.PUBLIC_IMAGES, storedName(url)).catch(() => {})),
  ...documents.map((key) => store.remove(store.PRIVATE_DOCUMENTS, key).catch(() => {})),
]);
const removeStored = (stored) => removeFiles(stored.images.map((i) => i.url), stored.documents.map((d) => d.sealed.fileKey));

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif', 'image/gif': '.gif' };

/** Puts a group's pictures and documents from the ZIP into storage, before any record names them. */
async function storeFiles(group, zip) {
  const out = { images: [], documents: [] };
  const read = async (item) => {
    const file = zip.files.get(item.path);
    if (!file?.disk) throw new Error(`"${item.fileName}" is not usable in the ZIP`);
    return { data: await fs.readFile(file.disk), type: file.type };
  };
  try {
    // display order first, then the order of the sheet
    const pictures = group.media.filter((m) => m.kind === 'image').sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000) || a.row - b.row);
    for (const item of pictures) {
      const { data, type } = await read(item);
      const name = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${EXT[type]}`;
      await store.put(store.PUBLIC_IMAGES, name, data, type);
      out.images.push({ item, url: `${zip.base}/uploads/${name}` });
    }
    for (const item of group.documents) {
      const { data, type } = await read(item);
      out.documents.push({ item, sealed: await saveDocument(data), mimeType: type, size: data.length });
    }
    return out;
  } catch (e) {
    await removeStored(out);
    throw e;
  }
}

async function discard(propertyId) {
  const [images, units, documents] = await Promise.all([
    PropertyImage.find({ property: propertyId }).select('url').lean(),
    PropertyUnit.find({ property: propertyId }).select('images').lean(),
    PropertyDocument.find({ property: propertyId }).select('fileKey').lean(),
  ]);
  await removeFiles([...images, ...units.flatMap((u) => u.images || [])].map((i) => i.url), documents.map((d) => d.fileKey));
  await PropertyImage.deleteMany({ property: propertyId });
  await PropertyDocument.deleteMany({ property: propertyId });
  await PropertyUnit.deleteMany({ property: propertyId });
  await PriceHistory.deleteMany({ property: propertyId });
  await Property.deleteOne({ _id: propertyId });
}

async function writeGroup(batch, user, group, session, stored) {
  const d = input.createInput.parse(group.property); // checked again against today's rules
  const columns = input.toColumns(d, { type: d.property_type, purpose: d.purpose });
  const video = group.media.find((m) => m.kind === 'video');
  const tour = group.media.find((m) => m.kind === 'tour');
  const parsedTour = tour && parseTourEmbed(tour.url);
  if (video) columns.videoUrl = video.url;
  if (parsedTour) Object.assign(columns, { tourUrl: parsedTour.url, tourProvider: parsedTour.provider });
  if (columns['ownerInfo.name'] || columns['ownerInfo.jointOwnersEnc']) columns['ownerInfo.declaredAt'] = batch.confirmedAt;

  const options = session ? { session } : {};
  const building = stored.images.filter((i) => !i.item.unitKey);
  const cover = building.find((i) => i.item.cover) || building[0];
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
    coverImage: cover?.url,
    importSource: { batch: batch._id, key: group.key, complete: false },
    verification: {
      checklist: true, status: 'pending', submittedAt: new Date(), contentRevision: 1,
      history: [
        { action: 'submitted', to: 'pending', note: `Bulk import ${batch.reference}`, by: user._id, byRole: user.role },
        ...stored.documents.map((d) => historyPush(user, 'document_uploaded', { note: DOC_LABEL[d.item.type] })['verification.history'].$each[0]),
      ],
    },
  }], options);

  try {
    if (hooks.beforeUnits) await hooks.beforeUnits(group);
    const rows = group.units.map((u) => {
      const data = units.toUnit(units.createUnit.parse(u));
      const problem = units.unitProblems(data, d.purpose)[0];
      if (problem) throw new Error(`Unit ${data.unitNumber}: ${problem.message}`);
      const pictures = stored.images.filter((i) => i.item.unitKey === unitKey(data.unitNumber))
        .map((i) => ({ url: i.url, caption: i.item.caption, category: i.item.category }));
      return { ...data, property: property._id, createdBy: user._id, importBatch: batch._id, ...(pictures.length ? { images: pictures } : {}) };
    });
    if (rows.length) await PropertyUnit.insertMany(rows, options);
    if (building.length) {
      await PropertyImage.insertMany(building.map((i, n) => ({ property: property._id, url: i.url, category: i.item.category, caption: i.item.caption, sortOrder: n })), options);
    }
    if (stored.documents.length) {
      await PropertyDocument.insertMany(stored.documents.map((d) => ({
        property: property._id, type: d.item.type, ...d.sealed, originalName: baseName(d.item.path).slice(0, 200),
        mimeType: d.mimeType, sizeBytes: d.size, description: d.item.description, uploadedBy: user._id,
      })), options);
    }
    await PriceHistory.create([{ property: property._id, price: d.price, alerted: true }], options);
    await Property.updateOne({ _id: property._id }, { $set: { 'importSource.complete': true } }, options);
  } catch (e) {
    if (!session) await discard(property._id);
    throw e;
  }
  return property._id;
}

async function createGroup(batch, user, group, zip) {
  const stored = zip ? await storeFiles(group, zip) : { images: [], documents: [] };
  try {
    if (!(await supportsTransactions())) return await writeGroup(batch, user, group, null, stored);
    const session = await mongoose.startSession();
    try {
      let id;
      await session.withTransaction(async () => { id = await writeGroup(batch, user, group, session, stored); });
      return id;
    } finally {
      await session.endSession();
    }
  } catch (e) {
    await removeStored(stored);
    throw e;
  }
}

/** The photos and documents of this group: attached from the ZIP, or (uploads checked before ZIPs) awaited. */
async function filesFor(propertyId, group, attached) {
  const state = attached ? { status: 'attached', attachedAt: new Date() } : {};
  const saved = await PropertyUnit.find({ property: propertyId }).select('unitKey').lean();
  const unitId = new Map(saved.map((u) => [u.unitKey, u._id]));
  return [
    ...group.media.filter((m) => m.kind === 'image').map((m) => ({
      ...state, kind: 'image', key: group.key, property: propertyId, unit: m.unitKey ? unitId.get(m.unitKey) : undefined,
      unitNumber: m.unitNumber, category: m.category, label: m.label, fileName: m.fileName, caption: m.caption, cover: m.cover,
    })),
    ...group.documents.map((doc) => ({
      ...state, kind: 'document', key: group.key, property: propertyId, category: doc.type, label: doc.label, fileName: doc.fileName, reference: doc.reference,
    })),
  ];
}

function explain(e) {
  if (e.code === 11000) return 'This conflicts with a record saved at the same moment. Retry the import.';
  if (e.name === 'ZodError') return e.issues[0]?.message || 'The data no longer passes validation.';
  return 'This property could not be saved. Nothing of it was kept; retry the import.';
}

async function importGroup(batch, user, group, zip) {
  const base = { key: group.key, row: group.row, title: group.title };
  const existing = await Property.findOne({ user: user._id, submissionKey: group.fingerprint }).select('importSource').lean();
  if (existing) {
    if (existing.importSource?.complete === false) await discard(existing._id);
    else if (String(existing.importSource?.batch) !== String(batch._id)) {
      return { result: { ...base, status: 'skipped', property: existing._id, message: 'Already imported earlier; left unchanged.' }, files: [] };
    }
  }
  const id = existing && existing.importSource?.complete !== false ? existing._id : await createGroup(batch, user, group, zip);
  return {
    result: { ...base, status: 'imported', property: id, units: await PropertyUnit.countDocuments({ property: id }) },
    files: await filesFor(id, group, !!zip),
  };
}

/** The batch's ZIP, restored and unpacked again; null for a batch that never had one. */
async function openBatchZip(batch, base) {
  if (!batch.originals?.zip) return null;
  const temp = path.join(os.tmpdir(), `rni-run-${crypto.randomBytes(12).toString('hex')}.zip`);
  try {
    await originals.restore(batch.originals.zip, temp);
    const archive = await openArchive(temp);
    return { base, files: new Map(archive.files.map((f) => [f.path, f])), dispose: archive.dispose };
  } finally {
    await fs.rm(temp, { force: true });
  }
}

/** Processes a batch that has just been claimed (status 'processing'). */
async function run(batchId, user, base) {
  const batch = await PropertyImport.findById(batchId).lean();
  const sealed = openText(batch.payload);
  if (!sealed) {
    await PropertyImport.updateOne({ _id: batchId }, { $set: { status: 'failed', completedAt: new Date() } });
    return;
  }
  const done = new Set(batch.results.filter((r) => r.status === 'imported').map((r) => r.key));
  const queue = JSON.parse(sealed).filter((g) => !done.has(g.key));
  let created = 0;
  const zip = await openBatchZip(batch, base);

  for (const group of queue) {
    let outcome;
    try {
      outcome = await importGroup(batch, user, group, zip);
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

  await zip?.dispose();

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
