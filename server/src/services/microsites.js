// Microsite content, ownership and publication.
//
// Sections are stored in "batches". A save writes a complete new batch beside
// the current one and only then points the microsite at it, in one atomic
// update that also checks the revision. If anything fails, the pointer has not
// moved and the previous content is intact — no transaction needed, so it
// behaves the same on a single server and on a replica set.
//
// A microsite has a draft (sectionBatch + theme + navbar) and, once published,
// a snapshot of what visitors see (published.*). Saving never changes the
// public page; publishing does. Microsites published before snapshots existed
// have none: their draft is what visitors see until the first new save, which
// takes the snapshot first.
const mongoose = require('mongoose');
const Microsite = require('../models/Microsite');
const MicrositeSection = require('../models/MicrositeSection');
const Property = require('../models/Property');
const Project = require('../models/Project');
const { managesUserId } = require('./staffScope');
const { HttpError } = require('../utils/helpers');

const STALE = 'This microsite was changed somewhere else since you opened it. Reload to get the latest version.';
const ORPHAN_AGE_MS = 60 * 60 * 1000;

const revisionOf = (m) => m.revision || 0;
/** Documents from before revisions have no field: that is revision 0. */
const atRevision = (n) => (n === 0 ? { $in: [0, null] } : n);
const hasSnapshot = (m) => Number.isInteger(m.published?.revision);

/** What visitors see. */
const liveContent = (m) => (hasSnapshot(m)
  ? { batch: m.published.batch || null, theme: m.published.theme, navbar: m.published.navbar }
  : { batch: m.sectionBatch || null, theme: m.theme, navbar: m.navbar });
const draftContent = (m) => ({ batch: m.sectionBatch || null, theme: m.theme, navbar: m.navbar });

const hasUnpublishedChanges = (m) => m.status === 'published' && hasSnapshot(m) && m.published.revision !== revisionOf(m);

/* ------------------------------------------------------------- ownership */

/** The account that owns what the microsite is about: the listing's owner or
 *  the project's builder, as of now. Falls back to its creator only when that
 *  listing or project no longer exists. */
async function ownerOf(m) {
  if (m.property) {
    const property = await Property.findById(m.property).select('user').lean();
    if (property) return property.user;
  } else if (m.project) {
    const project = await Project.findById(m.project).select('builder').lean();
    if (project) return project.builder;
  }
  return m.createdBy;
}

/** The owner, an admin, or the employee assigned to the owner. Who happened to
 *  click "create" gives no rights of its own. */
async function canManage(user, m) {
  if (!user) return false;
  const owner = await ownerOf(m);
  return String(owner) === String(user._id) || managesUserId(user, owner);
}

/** Mongo filter for the microsites of everything these accounts own. */
async function ownedByFilter(userIds) {
  const [properties, projects] = await Promise.all([
    Property.find({ user: { $in: userIds } }).select('_id').lean(),
    Project.find({ builder: { $in: userIds } }).select('_id').lean(),
  ]);
  return { $or: [{ property: { $in: properties.map((p) => p._id) } }, { project: { $in: projects.map((p) => p._id) } }] };
}

/* -------------------------------------------------------------- sections */

function sectionRows(micrositeId, batch, sections) {
  return [...sections]
    .map((s, i) => ({ s, at: s.sectionOrder ?? i, i }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map(({ s }, order) => ({
      microsite: micrositeId,
      batch,
      sectionType: s.sectionType,
      sectionOrder: order,
      isVisible: s.isVisible,
      sectionData: s.sectionData,
      settings: s.settings,
    }));
}

/** One batch in display order. `_id` breaks ties on purpose — older microsites
 *  were saved with every section at sectionOrder 0. */
function readBatch(micrositeId, batch, visibleOnly) {
  const filter = { microsite: micrositeId, batch };
  if (visibleOnly) filter.isVisible = true;
  return MicrositeSection.find(filter).sort({ sectionOrder: 1, _id: 1 }).lean();
}

/** A microsite with its draft or live sections. A save may replace the batch
 *  between the two reads, so an empty result is read once more. */
async function loadSections(m, { live = false, visibleOnly = false } = {}) {
  const pick = live ? liveContent : draftContent;
  const rows = await readBatch(m._id, pick(m).batch, visibleOnly);
  if (rows.length) return { content: pick(m), sections: rows };
  const fresh = await Microsite.findById(m._id).lean();
  if (!fresh) return { content: pick(m), sections: rows };
  return { content: pick(fresh), sections: await readBatch(fresh._id, pick(fresh).batch, visibleOnly) };
}

const dropBatches = (micrositeId, batches, keep) => {
  const kept = keep.map((b) => String(b || null));
  const gone = batches.filter((b) => !kept.includes(String(b || null)));
  return gone.length ? MicrositeSection.deleteMany({ microsite: micrositeId, batch: { $in: gone } }) : null;
};

/** Removes what a replaced version or an interrupted save left behind. Failure
 *  here loses nothing, so it never fails the request. */
async function tidy(after, replaced) {
  try {
    const keep = [after.sectionBatch || null, hasSnapshot(after) ? after.published.batch || null : after.sectionBatch || null];
    await dropBatches(after._id, replaced, keep);
    await MicrositeSection.deleteMany({
      microsite: after._id,
      batch: { $nin: keep },
      createdAt: { $lt: new Date(Date.now() - ORPHAN_AGE_MS) },
    });
  } catch (e) {
    console.error(`[microsite ${after._id}] could not remove old sections: ${e.message}`);
  }
}

/* ------------------------------------------------------------------ save */

/**
 * Saves any of sections / theme / navbar / slug as one new revision of the
 * draft. `expected` is the revision the editor loaded; a different one on the
 * server means someone else saved, and nothing is written (409).
 */
async function saveDraft(m, { sections, theme, navbar, slug }, expected) {
  const current = revisionOf(m);
  if (expected !== undefined && expected !== current) throw new HttpError(409, STALE);

  const set = {};
  if (theme) set.theme = { ...m.theme, ...theme };
  if (navbar) set.navbar = { ...m.navbar, ...navbar };
  if (slug && slug !== m.slug) {
    if (await Microsite.exists({ slug, _id: { $ne: m._id } })) throw new HttpError(409, 'That URL is already taken — try another.');
    set.slug = slug;
  }
  if (!sections && !Object.keys(set).length) return m;

  // a page published before snapshots existed keeps showing what it shows now
  if (m.status === 'published' && !hasSnapshot(m)) {
    set.published = { batch: m.sectionBatch || null, theme: m.theme, navbar: m.navbar, revision: current, at: m.publishedAt || new Date() };
  }

  let batch = null;
  if (sections) {
    batch = new mongoose.Types.ObjectId();
    try {
      await MicrositeSection.insertMany(sectionRows(m._id, batch, sections));
    } catch (e) {
      await MicrositeSection.deleteMany({ microsite: m._id, batch }).catch(() => {});
      console.error(`[microsite ${m._id}] sections not saved: ${e.message}`);
      throw new HttpError(500, 'Your changes could not be saved. The previous version is unchanged — please try again.');
    }
    set.sectionBatch = batch;
    if (m.templateId !== 'custom') set.templateId = 'custom';
  }

  let after;
  try {
    after = await Microsite.findOneAndUpdate(
      { _id: m._id, revision: atRevision(current) },
      { $set: { ...set, revision: current + 1 } },
      { new: true }
    ).lean();
  } catch (e) {
    if (batch) await MicrositeSection.deleteMany({ microsite: m._id, batch }).catch(() => {});
    if (e.code === 11000) throw new HttpError(409, 'That URL is already taken — try another.');
    throw e;
  }
  if (!after) {
    if (batch) await MicrositeSection.deleteMany({ microsite: m._id, batch }).catch(() => {});
    throw new HttpError(409, STALE);
  }
  await tidy(after, sections ? [m.sectionBatch || null] : []);
  return after;
}

/* ------------------------------------------------------------ publishing */

/** Makes the saved draft the public page. */
async function publish(m, expected) {
  const current = revisionOf(m);
  if (expected !== undefined && expected !== current) throw new HttpError(409, STALE);
  const visible = await MicrositeSection.exists({ microsite: m._id, batch: m.sectionBatch || null, isVisible: true });
  if (!visible) throw new HttpError(422, 'Add at least one visible section before publishing');

  const now = new Date();
  const after = await Microsite.findOneAndUpdate(
    { _id: m._id, revision: atRevision(current) },
    {
      $set: {
        status: 'published',
        publishedAt: now,
        published: { batch: m.sectionBatch || null, theme: m.theme, navbar: m.navbar, revision: current, at: now },
      },
    },
    { new: true }
  ).lean();
  if (!after) throw new HttpError(409, STALE);
  await tidy(after, hasSnapshot(m) ? [m.published.batch || null] : []);
  return after;
}

async function unpublish(m) {
  const after = await Microsite.findByIdAndUpdate(m._id, { $set: { status: 'draft' }, $unset: { published: 1 } }, { new: true }).lean();
  if (!after) throw new HttpError(404, 'Microsite not found');
  await tidy(after, hasSnapshot(m) ? [m.published.batch || null] : []);
  return after;
}

async function remove(m) {
  await Microsite.findByIdAndDelete(m._id);
  await MicrositeSection.deleteMany({ microsite: m._id });
}

module.exports = {
  STALE, revisionOf, hasSnapshot, hasUnpublishedChanges, liveContent, draftContent,
  ownerOf, canManage, ownedByFilter, sectionRows, loadSections, saveDraft, publish, unpublish, remove,
};
