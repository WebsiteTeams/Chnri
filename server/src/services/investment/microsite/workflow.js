// Review and publishing of an investment microsite.
//
//   draft ──submit──▶ [a copy] submitted ──approve──▶ approved ──publish──▶ published
//                                  │                      │                     │
//                              withdraw / reject      (stays approved)      unpublish / replaced
//                                  ▼                                            ▼
//                       withdrawn / rejected                               previous
//
// Submitting copies the draft, so the provider keeps editing while RNI reviews
// the copy. Only a version an admin approved can ever be published (also again
// later, as a roll-back). Every change of state is one conditional update, so
// two people acting at once cannot both win.
const { InvestmentMicrosite, InvestmentMicrositeVersion: Version } = require('../../../models/InvestmentMicrosite');
const { InvestmentAuditLog } = require('../../../models/Investment');
const User = require('../../../models/User');
const { notify } = require('../../notify');
const core = require('../core');
const { HttpError } = require('../../../utils/helpers');
const svc = require('./service');
const cat = require('./catalog');

const PUBLISHABLE_OPPORTUNITY = ['approved', 'published'];
const link = (o) => `/dashboard/provider/investments/${o._id}/microsite`;
const title = (o) => o.title || o.projectName || 'your listing';
const log = (user, ms, entry) => core.audit(user, { entityType: 'InvestmentMicrosite', entityId: ms._id, subject: ms.provider, ...entry });
const tell = (args) => notify({ kind: 'investment', ...args }).catch(() => {});

async function bumpNumber(ms) {
  const before = await InvestmentMicrosite.findOneAndUpdate({ _id: ms._id }, { $inc: { nextNumber: 1 } }, { new: false });
  return before.nextNumber;
}

/* ---------------------------------------------------------------- submit */

async function submit(ms, opportunity, { note } = {}, user) {
  if (opportunity.status === 'closed') throw new HttpError(409, 'This opportunity is closed.');
  if (!ms.draft) throw new HttpError(409, 'There is no draft to submit.');
  const pending = ms.pending ? await Version.findById(ms.pending).lean() : null;
  if (pending?.status === 'submitted') throw new HttpError(409, 'A version is already waiting for RNI review. Withdraw it first if you want to send a newer one.');
  if (pending?.status === 'approved') throw new HttpError(409, 'RNI has approved a version that you have not published yet. Publish it, or withdraw it, before sending another.');
  const draft = await Version.findById(ms.draft).lean();
  if (!draft || draft.status !== 'draft') throw new HttpError(409, svc.STALE);

  // the whole page is checked again: this copy is what an admin will approve
  const sections = svc.cleanSections(draft.sections);
  await svc.checkBindings(sections, opportunity);
  const design = svc.cleanDesign(draft.design);

  const number = await bumpNumber(ms);
  const v = await Version.create({
    microsite: ms._id, opportunity: opportunity._id, number, status: 'submitted', source: draft.source, basedOn: draft._id,
    sections, design, createdBy: user._id, note: note || `Sent for review from the draft`, submittedAt: new Date(),
  });
  const moved = await InvestmentMicrosite.findOneAndUpdate({ _id: ms._id, pending: ms.pending || null }, { $set: { pending: v._id } }, { new: true });
  if (!moved) { await Version.deleteOne({ _id: v._id }); throw new HttpError(409, svc.STALE); }

  await log(user, ms, { action: 'microsite_submitted', to: `v${number}` });
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  await Promise.all(admins.map((a) => tell({ user_id: a._id, title: `Microsite page for review: ${title(opportunity)}`, body: `Version ${number} was submitted.`, link: '/dashboard/admin/investments/microsites' })));
  return v;
}

async function withdraw(ms, user) {
  const v = await Version.findOneAndUpdate({ _id: ms.pending, microsite: ms._id, status: 'submitted' }, { $set: { status: 'withdrawn' } }, { new: true });
  if (!v) throw new HttpError(409, 'There is no submitted version to withdraw.');
  await InvestmentMicrosite.updateOne({ _id: ms._id, pending: v._id }, { $unset: { pending: 1 } });
  await log(user, ms, { action: 'microsite_withdrawn', from: `v${v.number}` });
  return v;
}

/* ----------------------------------------------------------- admin review */

async function decide(ms, opportunity, versionId, { decision, note }, admin) {
  if (!['approve', 'reject'].includes(decision)) throw new HttpError(400, 'decision must be approve or reject');
  const text = String(note || '').trim().slice(0, 500);
  if (decision === 'reject' && text.length < 5) throw new HttpError(400, 'Say what the provider should change (at least a few words).');
  const now = new Date();
  const v = await Version.findOneAndUpdate(
    { _id: versionId, microsite: ms._id, status: 'submitted' },
    { $set: { status: decision === 'approve' ? 'approved' : 'rejected', reviewedAt: now, reviewedBy: admin._id, reviewNote: text || undefined, ...(decision === 'approve' ? { approvedAt: now } : {}) } },
    { new: true }
  );
  if (!v) throw new HttpError(409, 'That version is no longer waiting for review.');
  await log(admin, ms, { action: decision === 'approve' ? 'microsite_approved' : 'microsite_rejected', to: `v${v.number}`, reason: text || undefined });
  await tell({
    user_id: ms.provider, title: decision === 'approve' ? `Your page for "${title(opportunity)}" was approved` : `Your page for "${title(opportunity)}" needs changes`,
    body: decision === 'approve' ? 'You can publish it now.' : text, link: link(opportunity),
  });
  return v;
}

async function suspend(ms, opportunity, reason, admin) {
  const text = String(reason || '').trim().slice(0, 500);
  if (text.length < 5) throw new HttpError(400, 'Give a reason (at least a few words).');
  await InvestmentMicrosite.updateOne({ _id: ms._id }, { $set: { suspended: { reason: text, at: new Date(), by: admin._id } } });
  await log(admin, ms, { action: 'microsite_suspended', reason: text });
  await tell({ user_id: ms.provider, title: `Your page for "${title(opportunity)}" was taken down`, body: text, link: link(opportunity) });
}

async function unsuspend(ms, opportunity, admin) {
  await InvestmentMicrosite.updateOne({ _id: ms._id }, { $unset: { suspended: 1 } });
  await log(admin, ms, { action: 'microsite_unsuspended' });
  await tell({ user_id: ms.provider, title: `Your page for "${title(opportunity)}" can be shown again`, link: link(opportunity) });
}

/* -------------------------------------------------------------- publishing */

/** Publish an approved version, or roll back to one that was approved and published before. */
async function publish(ms, opportunity, versionId, user) {
  if (ms.suspended) throw new HttpError(403, 'RNI has taken this page down. Contact RNI to have it restored.');
  if (opportunity.adminHold) throw new HttpError(409, 'This opportunity is on hold.');
  if (!PUBLISHABLE_OPPORTUNITY.includes(opportunity.status)) throw new HttpError(409, 'Your opportunity must be approved by RNI before its page can be published.');
  const oldLive = ms.live || null;
  const v = await Version.findOneAndUpdate(
    { _id: versionId, microsite: ms._id, approvedAt: { $ne: null }, status: { $in: ['approved', 'previous'] } },
    { $set: { status: 'published', publishedAt: new Date() } },
    { new: true }
  );
  if (!v) throw new HttpError(409, 'Only a version RNI has approved can be published.');
  const moved = await InvestmentMicrosite.findOneAndUpdate({ _id: ms._id, live: oldLive }, { $set: { live: v._id }, ...(String(ms.pending) === String(v._id) ? { $unset: { pending: 1 } } : {}) }, { new: true });
  if (!moved) { await Version.updateOne({ _id: v._id }, { $set: { status: 'previous' } }); throw new HttpError(409, svc.STALE); }
  if (oldLive) await Version.updateOne({ _id: oldLive, status: 'published' }, { $set: { status: 'previous' } });
  await log(user, ms, { action: 'microsite_published', to: `v${v.number}`, from: oldLive ? 'replaced the live version' : undefined });
  return v;
}

async function unpublish(ms, user) {
  if (!ms.live) throw new HttpError(409, 'Nothing is published.');
  const v = await Version.findOneAndUpdate({ _id: ms.live, status: 'published' }, { $set: { status: 'previous' } }, { new: true });
  await InvestmentMicrosite.updateOne({ _id: ms._id, live: ms.live }, { $unset: { live: 1 } });
  await log(user, ms, { action: 'microsite_unpublished', from: v ? `v${v.number}` : undefined });
  return v;
}

/* ----------------------------------------------------------------- summary */

const label = (t) => cat.SECTIONS[t]?.label || t;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Plain-language list of what a version changes compared with another (the live one). */
function describeChanges(version, base) {
  if (!base) return ['This is the first version of the page: every section is new.'];
  const out = [];
  const before = new Map((base.sections || []).map((s) => [s.id, s]));
  const after = new Map((version.sections || []).map((s) => [s.id, s]));
  for (const s of version.sections || []) {
    const b = before.get(s.id);
    if (!b) { out.push(`Added: ${label(s.type)}`); continue; }
    if (b.enabled !== s.enabled) out.push(`${label(s.type)}: switched ${s.enabled ? 'on' : 'off'}`);
    if (!same(b.content, s.content)) out.push(`${label(s.type)}: wording or choices changed`);
    if (!same(b.settings, s.settings)) out.push(`${label(s.type)}: layout or look changed`);
  }
  for (const b of base.sections || []) if (!after.has(b.id)) out.push(`Removed: ${label(b.type)}`);
  const common = (list, other) => list.filter((s) => other.has(s.id)).map((s) => s.id);
  if (!same(common(version.sections || [], before), common(base.sections || [], after))) out.push('Sections were re-ordered');
  for (const k of Object.keys(version.design || {})) if (!same((version.design || {})[k], (base.design || {})[k])) out.push(`Design: ${k} changed from ${(base.design || {})[k] ?? 'default'} to ${version.design[k]}`);
  return out.length ? out : ['No visible change compared with the live page.'];
}

async function history(ms) {
  const rows = await InvestmentAuditLog.find({ entityType: 'InvestmentMicrosite', entityId: ms._id }).sort({ createdAt: -1 }).limit(100).lean();
  return rows.map((r) => ({ action: r.action, by: r.actorRole || null, from: r.from || null, to: r.to || null, reason: r.reason || null, at: r.createdAt }));
}

module.exports = { submit, withdraw, decide, suspend, unsuspend, publish, unpublish, describeChanges, history, PUBLISHABLE_OPPORTUNITY };
