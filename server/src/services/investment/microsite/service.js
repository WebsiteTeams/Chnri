// Validation, drafts, versions and restore for investment microsites.
const crypto = require('crypto');
const { InvestmentMicrosite, InvestmentMicrositeVersion: Version } = require('../../../models/InvestmentMicrosite');
const { InvestmentOpportunity, InvestmentDocument } = require('../../../models/Investment');
const { promises } = require('../referral');
const { HttpError } = require('../../../utils/helpers');
const cat = require('./catalog');

const MAX_SECTIONS = 30;
const MAX_SECTION_BYTES = 20 * 1024;
const STALE = 'This page was changed somewhere else since you opened it. Reload to get the latest version.';
const ID = /^[a-z0-9-]{4,40}$/;

// Free text may not carry markup, script or addresses, and may not promise returns.
const MARKUP = /<\s*\/?\s*[a-z!?]|javascript:|data:\s*text/i;
const ADDRESS = /(https?:\/\/|www\.)\S+/i;
function textProblem(value, depth = 0) {
  if (depth > 6) return 'is nested too deeply';
  if (typeof value === 'string') {
    if (MARKUP.test(value)) return 'must be plain text (no HTML or script)';
    if (ADDRESS.test(value)) return 'must not contain web addresses';
    if (promises(value)) return 'must not promise or guarantee returns';
    return null;
  }
  if (Array.isArray(value)) { for (const v of value) { const p = textProblem(v, depth + 1); if (p) return p; } return null; }
  if (value && typeof value === 'object') { for (const v of Object.values(value)) { const p = textProblem(v, depth + 1); if (p) return p; } }
  return null;
}

const newId = () => `s-${crypto.randomBytes(5).toString('hex')}`;
const fail = (msg) => { throw new HttpError(422, msg); };

/** A section as the catalog would create it. */
function blank(type, over = {}) {
  const def = cat.SECTIONS[type];
  return {
    id: newId(), type, enabled: !['faq', 'timeline'].includes(type),
    content: def.content.parse({}), settings: cat.settingsSchema(type).parse({}), ...over,
  };
}

function defaultSections(template = 'investor-classic') {
  const order = [...cat.TEMPLATES[template].on];
  // switched-off sections sit where they would appear if they were on, not after the closing call to action
  for (const type of cat.CANONICAL.filter((t) => !order.includes(t))) {
    const rank = cat.CANONICAL.indexOf(type);
    let at = order.findIndex((t) => cat.CANONICAL.indexOf(t) > rank);
    if (at < 0) at = order.length;
    order.splice(at, 0, type);
  }
  return order.map((t) => blank(t, { enabled: cat.TEMPLATES[template].on.includes(t) }));
}

/** Checks one section against its own schema. Returns the clean section. */
function cleanSection(raw, index) {
  const where = `Section ${index + 1}`;
  if (!raw || typeof raw !== 'object') fail(`${where}: not a section`);
  const def = cat.SECTIONS[raw.type];
  if (!def) fail(`${where}: unknown section type`);
  if (typeof raw.id !== 'string' || !ID.test(raw.id)) fail(`${where}: invalid id`);
  const content = def.content.safeParse(raw.content ?? {});
  if (!content.success) fail(`${def.label}: ${content.error.issues[0].path.join('.') || 'content'} — ${content.error.issues[0].message}`);
  const settings = cat.settingsSchema(raw.type).safeParse(raw.settings ?? {});
  if (!settings.success) fail(`${def.label}: setting ${settings.error.issues[0].path.join('.')} — ${settings.error.issues[0].message}`);
  if (typeof raw.enabled !== 'boolean') fail(`${def.label}: enabled must be true or false`);
  const bad = textProblem(content.data);
  if (bad) fail(`${def.label}: text ${bad}`);
  if (Buffer.byteLength(JSON.stringify(content.data)) > MAX_SECTION_BYTES) fail(`${def.label}: this section holds too much content`);
  return { id: raw.id, type: raw.type, enabled: raw.enabled, content: content.data, settings: settings.data };
}

/**
 * The whole page. Structure rules, in one place:
 *  - known types only, unique ids, at most one of a non-repeatable type
 *  - the mandatory sections are always there and always on: if one is missing
 *    it is put back in its usual place, and if it was switched off it is switched on
 */
function cleanSections(list) {
  if (!Array.isArray(list)) fail('sections must be a list');
  if (list.length > MAX_SECTIONS) fail(`A page can have at most ${MAX_SECTIONS} sections`);
  const out = list.map(cleanSection);
  const ids = new Set();
  const seen = {};
  for (const s of out) {
    if (ids.has(s.id)) fail('Two sections share an id');
    ids.add(s.id);
    seen[s.type] = (seen[s.type] || 0) + 1;
    if (seen[s.type] > 1 && !cat.SECTIONS[s.type].repeatable) fail(`${cat.SECTIONS[s.type].label} can only be added once`);
  }
  for (const type of cat.MANDATORY) {
    const found = out.find((s) => s.type === type);
    if (found) { found.enabled = true; continue; }
    const rank = cat.CANONICAL.indexOf(type);
    let at = out.findIndex((s) => cat.CANONICAL.indexOf(s.type) > rank);
    if (at < 0) at = out.length;
    out.splice(at, 0, blank(type));
  }
  return out;
}

function cleanDesign(raw) {
  const r = cat.designSchema.safeParse(raw ?? {});
  if (!r.success) fail(`Design: ${r.error.issues[0].path.join('.')} — ${r.error.issues[0].message}`);
  return r.data;
}

/** Drops pictures and files that are no longer on the listing, so an old version still loads. */
async function prune(sections, opportunity) {
  const images = new Set(opportunity.images || []);
  const docIds = sections.filter((s) => s.type === 'documents').flatMap((s) => s.content.groups.flatMap((g) => g.docs)).filter((d) => /^[a-f0-9]{24}$/i.test(d));
  const docsOk = new Set(docIds.length
    ? (await InvestmentDocument.find({ _id: { $in: docIds }, opportunity: opportunity._id, scope: 'opportunity' }).select('_id').lean()).map((d) => String(d._id))
    : []);
  for (const s of sections) {
    if (s.type === 'hero' && s.content.image && !images.has(s.content.image)) s.content.image = '';
    if (s.type === 'gallery') {
      s.content.images = s.content.images.filter((n) => images.has(n));
      for (const k of Object.keys(s.content.captions)) if (!images.has(k)) delete s.content.captions[k];
    }
    if (s.type === 'documents') for (const g of s.content.groups) g.docs = g.docs.filter((d) => docsOk.has(d));
  }
  return sections;
}

/**
 * What a visitor (or a preview) is given for a version: checked again on every
 * read, so a stored page can never show a mandatory section off, and a damaged
 * one falls back to the standard layout instead of breaking the listing.
 * Only enabled sections are returned. Nothing here is a financial figure.
 */
async function render(version, opportunity) {
  if (!version) return null;
  let sections;
  try { sections = await prune(cleanSections(version.sections), opportunity); } catch { sections = defaultSections(); }
  let design;
  try { design = cleanDesign(version.design); } catch { design = cleanDesign({}); }
  return { version: version.number, design, sections: sections.filter((s) => s.enabled) };
}

/** The published microsite of an opportunity, or null (the standard page is then used). */
async function publicView(opportunity) {
  const ms = await InvestmentMicrosite.findOne({ opportunity: opportunity._id }).select('live suspended').lean();
  if (!ms?.live || ms.suspended) return null;
  const v = await Version.findOne({ _id: ms.live, status: 'published' }).lean();
  return render(v, opportunity);
}

/** Pictures and files may only be ones that belong to this opportunity. */
async function checkBindings(sections, opportunity) {
  const images = new Set(opportunity.images || []);
  const wantDocs = new Set();
  for (const s of sections) {
    if (s.type === 'hero' && s.content.image && !images.has(s.content.image)) fail('Hero: that picture is not one of this listing\'s pictures');
    if (s.type === 'gallery') {
      for (const n of s.content.images) if (!images.has(n)) fail('Gallery: that picture is not one of this listing\'s pictures');
      for (const k of Object.keys(s.content.captions)) if (!images.has(k)) fail('Gallery: a caption belongs to a picture that is not on this listing');
    }
    if (s.type === 'documents') for (const g of s.content.groups) for (const d of g.docs) wantDocs.add(d);
  }
  if (wantDocs.size) {
    const ids = [...wantDocs];
    if (ids.some((d) => !/^[a-f0-9]{24}$/i.test(d))) fail('Documents: unknown file');
    const have = await InvestmentDocument.countDocuments({ _id: { $in: ids }, opportunity: opportunity._id, scope: 'opportunity' });
    if (have !== ids.length) fail('Documents: a file listed is not one of this listing\'s documents');
  }
}

/* --------------------------------------------------------------- queries */

const atRevision = (n) => (n === 0 ? { $in: [0, null] } : n);

async function ensure(opportunity, user) {
  let ms = await InvestmentMicrosite.findOne({ opportunity: opportunity._id });
  if (ms) return ms;
  try { ms = await InvestmentMicrosite.create({ opportunity: opportunity._id, provider: opportunity.provider }); } catch (e) {
    if (e.code === 11000) return InvestmentMicrosite.findOne({ opportunity: opportunity._id });
    throw e;
  }
  await newVersion(ms, { sections: defaultSections(), design: cleanDesign({}), source: 'created', createdBy: user._id, note: 'First draft' });
  return InvestmentMicrosite.findById(ms._id);
}

/** Takes the next version number and writes a draft with it. */
async function newVersion(ms, fields) {
  const bumped = await InvestmentMicrosite.findOneAndUpdate({ _id: ms._id }, { $inc: { nextNumber: 1 } }, { new: false });
  const v = await Version.create({ microsite: ms._id, opportunity: ms.opportunity, number: bumped.nextNumber, status: 'draft', ...fields });
  const set = await InvestmentMicrosite.updateOne({ _id: ms._id, draft: { $in: [null, undefined] } }, { $set: { draft: v._id } });
  if (!set.modifiedCount) { await Version.deleteOne({ _id: v._id }); throw new HttpError(409, STALE); }
  return v;
}

const shapeVersion = (v, { full = false } = {}) => ({
  id: String(v._id), number: v.number, status: v.status, source: v.source, revision: v.revision || 0, note: v.note || null,
  basedOn: v.basedOn ? String(v.basedOn) : null, createdAt: v.createdAt, updatedAt: v.updatedAt, submittedAt: v.submittedAt || null,
  reviewedAt: v.reviewedAt || null, reviewNote: v.reviewNote || null, publishedAt: v.publishedAt || null,
  // an admin has approved this version, so it can be (re)published
  approved: !!v.approvedAt,
  ...(full ? { sections: v.sections, design: v.design } : {}),
});

async function view(ms) {
  const [draft, live, pending] = await Promise.all([ms.draft && Version.findById(ms.draft).lean(), ms.live && Version.findById(ms.live).lean(), ms.pending && Version.findById(ms.pending).lean()]);
  return {
    id: String(ms._id), opportunityId: String(ms.opportunity),
    draft: draft && shapeVersion(draft, { full: true }), live: live && shapeVersion(live), pending: pending && shapeVersion(pending),
    suspended: ms.suspended ? { reason: ms.suspended.reason, at: ms.suspended.at } : null,
  };
}

/** A microsite always has a working draft. If one is missing (an interrupted restore, say), a new one starts from the live page, or the standard layout. */
async function ensureDraft(ms, opportunity, user) {
  if (ms.draft && await Version.exists({ _id: ms.draft, status: 'draft' })) return ms;
  await InvestmentMicrosite.updateOne({ _id: ms._id }, { $unset: { draft: 1 } });
  const live = ms.live ? await Version.findById(ms.live).lean() : null;
  let sections = defaultSections(); let design = cleanDesign({});
  if (live) { try { sections = await prune(cleanSections(live.sections), opportunity); design = cleanDesign(live.design); } catch { /* keep the standard layout */ } }
  const fresh = await InvestmentMicrosite.findById(ms._id);
  await newVersion(fresh, { sections, design, source: 'created', createdBy: user._id, basedOn: live?._id, note: live ? `New draft from version ${live.number}` : 'New draft' });
  return InvestmentMicrosite.findById(ms._id);
}

/**
 * A picture or document can be removed from the listing after the draft chose it.
 * The draft is cleaned when the builder opens, so its next save is not refused over something that no longer exists.
 */
async function heal(ms, opportunity) {
  if (!ms.draft) return;
  const cur = await Version.findById(ms.draft).lean();
  if (!cur || cur.status !== 'draft') return;
  let sections;
  try {
    // compare like with like: the database drops empty objects, so the stored copy is first cleaned the same way
    const cleaned = cleanSections(cur.sections);
    sections = await prune(JSON.parse(JSON.stringify(cleaned)), opportunity);
    if (JSON.stringify(sections) === JSON.stringify(cleaned)) return;
  } catch { return; }
  await Version.updateOne({ _id: cur._id, status: 'draft', revision: atRevision(cur.revision || 0) }, { $set: { sections }, $inc: { revision: 1 } });
}

/** Deleting a listing takes its microsite and every version with it. */
async function removeFor(opportunityId) {
  const ms = await InvestmentMicrosite.findOne({ opportunity: opportunityId }).select('_id').lean();
  if (!ms) return;
  await Version.deleteMany({ microsite: ms._id });
  await InvestmentMicrosite.deleteOne({ _id: ms._id });
}

/** Autosave / save: replaces sections and/or design of the draft in one atomic step. */
async function saveDraft(ms, opportunity, { sections, design, revision, template }) {
  if (!ms.draft) throw new HttpError(409, 'There is no draft to save into. Restore a version or start a new draft.');
  const cur = await Version.findById(ms.draft).lean();
  if (!cur || cur.status !== 'draft') throw new HttpError(409, STALE);
  const expected = cur.revision || 0;
  if (!Number.isInteger(revision) || revision !== expected) throw new HttpError(409, STALE);

  const set = {};
  if (sections !== undefined) {
    set.sections = cleanSections(sections);
    await checkBindings(set.sections, opportunity);
  }
  if (design !== undefined) set.design = cleanDesign({ ...cur.design, ...design });
  if (template !== undefined) {
    if (!cat.TEMPLATES[template]) fail('Unknown template');
    set.sections = applyTemplate(set.sections || cur.sections, template);
    set.design = cleanDesign({ ...(set.design || cur.design), ...cat.TEMPLATES[template].design, template });
    set.source = 'template';
  } else if (Object.keys(set).length) {
    set.source = 'edited';
  }
  if (!Object.keys(set).length) return cur;
  const after = await Version.findOneAndUpdate(
    { _id: cur._id, status: 'draft', revision: atRevision(expected) },
    { $set: set, $inc: { revision: 1 } }, { new: true }
  ).lean();
  if (!after) throw new HttpError(409, STALE);
  return after;
}

/** Re-orders and switches optional sections to suit a template. Content is untouched. */
function applyTemplate(sections, template) {
  const on = cat.TEMPLATES[template].on;
  const rank = (s) => { const i = on.indexOf(s.type); return i < 0 ? 1000 + cat.CANONICAL.indexOf(s.type) : i; };
  return cleanSections(sections
    .map((s, i) => ({ s, i, r: rank(s) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ s }) => ({ ...s, enabled: on.includes(s.type) })));
}

const history = (ms) => Version.find({ microsite: ms._id }).sort({ number: -1 }).limit(100).lean();

/**
 * Restore: copies an earlier version into a NEW draft. History is never rewritten.
 * An existing draft with changes is only replaced when the caller says so.
 */
async function restore(ms, opportunity, versionId, { replaceDraft = false } = {}, user) {
  const src = await Version.findOne({ _id: versionId, microsite: ms._id }).lean();
  if (!src) throw new HttpError(404, 'Version not found');
  const cur = ms.draft ? await Version.findById(ms.draft).lean() : null;
  if (cur && String(cur._id) === String(src._id)) throw new HttpError(409, 'That is already the current draft');
  if (cur && (cur.revision || 0) > 0 && !replaceDraft) throw new HttpError(409, 'You have unsaved-for-review changes in your draft. Restoring would replace them.');

  // the old content is checked again, and anything that no longer exists on the listing is dropped
  const sections = await prune(cleanSections(src.sections), opportunity);
  const design = cleanDesign(src.design);

  if (cur) {
    // the replaced draft stays in history as a "previous" version
    await Version.updateOne({ _id: cur._id, status: 'draft' }, { $set: { status: 'previous' } });
    await InvestmentMicrosite.updateOne({ _id: ms._id }, { $unset: { draft: 1 } });
  }
  const fresh = await InvestmentMicrosite.findById(ms._id);
  return newVersion(fresh, { sections, design, source: 'restored', basedOn: src._id, createdBy: user._id, note: `Restored from version ${src.number}` });
}

module.exports = {
  MAX_SECTIONS, STALE, ensureDraft, heal, removeFor, render, publicView, prune, defaultSections, cleanSections, cleanDesign, checkBindings, ensure, view, saveDraft, applyTemplate, history, restore, shapeVersion, textProblem, blank,
};
