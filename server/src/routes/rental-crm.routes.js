// Enquiries, visits, tenants, bookings and stays, under /api/rentals. Mounted by
// rental.routes.js, which has already required sign-in and applied the limits.
const router = require('express').Router();
const multer = require('multer');
const { z } = require('zod');
const m = require('../models/rental');
const c = require('../models/rentalTenancy');
const Lead = require('../models/Lead');
const Property = require('../models/Property');
const User = require('../models/User');
const { asyncHandler, HttpError, paginate, escapeRegex } = require('../utils/helpers');
const { saveDocument, sendDocument, sealText, openText } = require('../utils/fileCrypto');
const { assertSignature } = require('../utils/fileSignature');
const store = require('../utils/fileStore');
const { notify } = require('../services/notify');
const access = require('../services/rental/access');
const input = require('../services/rental/crmInput');
const allocation = require('../services/rental/allocation');

const { RentalLead, RentalVisit, RentalTenant, TenantDocument, Booking, Stay } = c;
const { RentalProperty, OrganizationMember, RentalActivity, Room, Bed } = m;

const MAX_DOCUMENTS = 20;
const OPEN_STAGES = c.LEAD_STAGES.filter((s) => !['booked', 'lost'].includes(s));
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const query = (req) => Object.fromEntries(Object.entries(req.query).filter(([, v]) => v !== ''));
const keyOf = (phone) => phone.replace(/\D/g, '').slice(-10);
const page = (rows, total, p, shape) => ({ data: rows.map(shape), pagination: { page: p.page, limit: p.limit, total, pages: Math.ceil(total / p.limit) } });

/* ------------------------------------------------------------ resolution */

const org = (...permissions) => asyncHandler(async (req, _res, next) => {
  req.ctx = await access.organizationContext(req.user, req.params.orgId);
  for (const p of permissions) req.ctx.assert(p);
  next();
});

/** One record of this organization, in a property the caller may reach. */
async function fetch(req, Model, id, what, populate = []) {
  const doc = isId(id) ? await Model.findOne({ _id: id, organization: req.ctx.organization._id }).populate(populate) : null;
  if (!doc || !req.ctx.mayReach(doc.property?._id || doc.property)) throw new HttpError(404, `${what} not found`);
  return doc;
}

async function fetchTenant(req, id = req.params.tenantId) {
  const doc = isId(id) ? await RentalTenant.findOne({ ...req.ctx.scope('properties'), _id: id }) : null;
  if (!doc) throw new HttpError(404, 'Tenant not found');
  return doc;
}

async function reachableProperty(req, id, { writable = true } = {}) {
  const property = isId(id) ? await RentalProperty.findOne({ _id: id, organization: req.ctx.organization._id }).lean() : null;
  if (!property || !req.ctx.mayReach(property._id)) throw new HttpError(422, 'Choose one of your properties');
  if (writable && property.archivedAt) throw new HttpError(409, 'That property is archived');
  return property;
}

const record = (req, action, summary, { property, tenant, changes } = {}) => access.log(req, req.ctx, { property, tenant, action, summary, changes });

/** Rent, deposit and token amounts may be set only by roles that see prices. */
function priced(req, data) {
  if (!req.ctx.can('pricing.view') && ['rent', 'deposit', 'token_amount', 'token_note'].some((k) => data[k] !== undefined)) {
    throw new HttpError(403, 'Your role cannot set rent, deposit or token amounts');
  }
  return data;
}

/* ------------------------------------------------------------ enquiries */

/** The owner, and members who handle enquiries, for one property. */
async function assignees(ctx, propertyId) {
  const roles = Object.entries(access.ROLE_PERMISSIONS).filter(([, p]) => p.includes('lead.manage')).map(([r]) => r);
  const [owner, members] = await Promise.all([
    User.findById(ctx.organization.owner).select('name').lean(),
    OrganizationMember.find({ organization: ctx.organization._id, status: 'active', role: { $in: roles }, $or: [{ allProperties: true }, { properties: propertyId }] })
      .populate('user', 'name').lean(),
  ]);
  return [...(owner ? [{ id: String(owner._id), name: owner.name }] : []), ...members.filter((x) => x.user).map((x) => ({ id: String(x.user._id), name: x.user.name }))];
}

async function checkAssignee(ctx, propertyId, userId) {
  if (userId && !(await assignees(ctx, propertyId)).some((a) => a.id === userId)) throw new HttpError(422, 'Choose someone who handles enquiries for that property');
}

const tellAssignee = (req, lead) => lead.assignedTo && String(lead.assignedTo) !== String(req.user._id)
  && notify({ user_id: lead.assignedTo, kind: 'followup', title: `Enquiry assigned to you: ${lead.name}`.slice(0, 200), body: req.ctx.organization.name, link: `/rentals/leads/${lead._id}` });

const openKey = (property, phoneKey) => `${property}|${phoneKey}`;
const duplicateLead = (e) => { throw e.code === 11000 ? new HttpError(409, 'There is already an open enquiry from this number for that property') : e; };
const LEAD_POPULATE = [{ path: 'property', select: 'name' }, { path: 'assignedTo', select: 'name' }];

const leadFields = (d) => ({
  name: d.name, phone: d.phone, email: d.email, source: d.source, sharing: d.sharing === '' ? null : d.sharing, roomCategory: d.room_category,
  budget: d.budget, moveInBy: d.move_in_by === '' ? null : d.move_in_by, assignedTo: d.assigned_to === '' ? null : d.assigned_to,
  followUpAt: d.follow_up_at === '' ? null : d.follow_up_at,
});
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** Archived properties stay on record but raise no more work. */
const notArchived = async (ctx) => [{ property: { $nin: await RentalProperty.distinct('_id', { organization: ctx.organization._id, archivedAt: { $ne: null } }) } }];

/** Scheduled visits that still matter: an open enquiry at a current property. */
async function openVisits(ctx) {
  const leads = await RentalLead.distinct('_id', { ...ctx.scope('property'), stage: { $in: OPEN_STAGES } });
  return { ...ctx.scope('property'), status: 'scheduled', lead: { $in: leads }, $and: await notArchived(ctx) };
}

function leadFilter(req, f) {
  const filter = req.ctx.scope('property');
  if (f.property) filter.property = req.ctx.mayReach(f.property) ? f.property : null;
  if (f.stage) filter.stage = f.stage;
  if (f.source) filter.source = f.source;
  if (f.mine === 'true') filter.assignedTo = req.user._id;
  if (f.due) {
    const end = new Date(allocation.today().getTime() + (24 - 5.5) * 3600 * 1000); // end of today in India
    filter.followUpAt = f.due === 'overdue' ? { $lt: new Date() } : { $lte: end };
    if (!f.stage) filter.stage = { $in: OPEN_STAGES };
  }
  if (f.q) {
    const like = new RegExp(escapeRegex(f.q), 'i');
    filter.$or = [{ name: like }, { phone: like }, { email: like }];
  }
  return filter;
}

const leadQuery = z.object({
  q: z.string().trim().max(80).optional(), property: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(), stage: z.enum(c.LEAD_STAGES).optional(),
  source: z.enum(c.LEAD_SOURCES).optional(), mine: z.enum(['true', 'false']).optional(), due: z.enum(['overdue', 'today']).optional(), sort: z.enum(['newest', 'follow_up']).optional(),
}).passthrough();

router.get('/organizations/:orgId/leads', org('lead.view'), asyncHandler(async (req, res) => {
  const f = leadQuery.parse(query(req));
  const p = paginate(req.query);
  const filter = leadFilter(req, f);
  if (f.due) filter.$and = await notArchived(req.ctx);
  const [rows, total] = await Promise.all([
    RentalLead.find(filter).sort(f.sort === 'follow_up' ? { followUpAt: 1, _id: 1 } : { createdAt: -1, _id: -1 }).skip(p.offset).limit(p.limit).populate(LEAD_POPULATE).lean(),
    RentalLead.countDocuments(filter),
  ]);
  res.json(page(rows, total, p, input.shapeLead));
}));

router.get('/organizations/:orgId/leads-board', org('lead.view'), asyncHandler(async (req, res) => {
  const f = leadQuery.parse(query(req));
  const current = await notArchived(req.ctx);
  const columns = await Promise.all(c.LEAD_STAGES.map(async (stage) => {
    const filter = { ...leadFilter(req, { ...f, stage: undefined, due: undefined }), stage, $and: current };
    const [rows, total] = await Promise.all([RentalLead.find(filter).sort({ followUpAt: 1, createdAt: -1 }).limit(30).populate(LEAD_POPULATE).lean(), RentalLead.countDocuments(filter)]);
    return { stage, total, leads: rows.map(input.shapeLead) };
  }));
  res.json({ data: columns });
}));

router.get('/organizations/:orgId/agenda', org('lead.view'), asyncHandler(async (req, res) => {
  const until = new Date(Date.now() + 14 * 24 * 3600 * 1000);
  const [current, open] = await Promise.all([notArchived(req.ctx), openVisits(req.ctx)]);
  const [follow, visits] = await Promise.all([
    RentalLead.find({ ...req.ctx.scope('property'), stage: { $in: OPEN_STAGES }, followUpAt: { $lte: until }, $and: current }).sort({ followUpAt: 1 }).limit(200).populate(LEAD_POPULATE).lean(),
    RentalVisit.find({ ...open, scheduledAt: { $lte: until } }).sort({ scheduledAt: 1 }).limit(200)
      .populate('lead', 'name').populate('property', 'name').lean(),
  ]);
  res.json({ follow_ups: follow.map(input.shapeLead), visits: visits.map(input.shapeVisit) });
}));

router.get('/organizations/:orgId/lead-insights', org('lead.view'), asyncHandler(async (req, res) => {
  const rows = await RentalLead.find(req.ctx.scope('property')).select('stage source lostReason').lean();
  const stages = Object.fromEntries(c.LEAD_STAGES.map((s) => [s, 0]));
  const sources = {};
  const reasons = {};
  for (const l of rows) {
    stages[l.stage] += 1;
    sources[l.source] ||= { total: 0, booked: 0 };
    sources[l.source].total += 1;
    if (l.stage === 'booked') sources[l.source].booked += 1;
    if (l.stage === 'lost' && l.lostReason) reasons[l.lostReason] = (reasons[l.lostReason] || 0) + 1;
  }
  const closed = stages.booked + stages.lost;
  res.json({
    total: rows.length, stages, sources, conversion: closed ? Math.round((stages.booked / closed) * 100) : null,
    lost_reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([reason, count]) => ({ reason, count })),
  });
}));

router.get('/organizations/:orgId/assignees', org('lead.manage'), asyncHandler(async (req, res) => {
  const property = await reachableProperty(req, req.query.property, { writable: false });
  res.json({ data: await assignees(req.ctx, property._id) });
}));

router.post('/organizations/:orgId/leads', org('lead.manage'), asyncHandler(async (req, res) => {
  const d = input.lead.parse(req.body);
  const property = await reachableProperty(req, d.property_id);
  await checkAssignee(req.ctx, property._id, d.assigned_to);
  const phoneKey = keyOf(d.phone);
  const lead = await RentalLead.create({
    ...defined(leadFields(d)), organization: req.ctx.organization._id, property: property._id, phoneKey,
    openKey: openKey(property._id, phoneKey), createdBy: req.user._id, timeline: [{ text: 'Enquiry added', actor: req.user._id }],
  }).catch(duplicateLead);
  await tellAssignee(req, lead);
  await record(req, 'lead_added', `Enquiry from ${lead.name}`, { property: property._id });
  res.status(201).json({ data: input.shapeLead(lead.toObject()) });
}));

router.get('/organizations/:orgId/leads/:leadId', org('lead.view'), asyncHandler(async (req, res) => {
  const lead = await fetch(req, RentalLead, req.params.leadId, 'Enquiry', [...LEAD_POPULATE, { path: 'notes.author', select: 'name' }, { path: 'timeline.actor', select: 'name' }]);
  const visits = await RentalVisit.find({ lead: lead._id }).sort({ scheduledAt: -1 }).lean();
  const l = lead.toObject();
  res.json({
    data: input.shapeLead(l),
    notes: l.notes.map((n) => ({ id: String(n._id), text: n.text, author: n.author?.name || '', at: n.at })).reverse(),
    timeline: l.timeline.map((t) => ({ text: t.text, actor: t.actor?.name || '', at: t.at })).reverse(),
    visits: visits.map(input.shapeVisit),
  });
}));

router.put('/organizations/:orgId/leads/:leadId', org('lead.manage'), asyncHandler(async (req, res) => {
  const d = input.lead.partial().parse(req.body);
  const lead = await fetch(req, RentalLead, req.params.leadId, 'Enquiry');
  const property = d.property_id ? (await reachableProperty(req, d.property_id))._id : lead.property;
  const assignee = d.assigned_to !== undefined ? d.assigned_to : lead.assignedTo && String(lead.assignedTo);
  if (d.assigned_to !== undefined || d.property_id) await checkAssignee(req.ctx, property, assignee);
  const reassigned = d.assigned_to && d.assigned_to !== String(lead.assignedTo || '');
  lead.set({ ...defined(leadFields(d)), property });
  if (d.phone) lead.phoneKey = keyOf(d.phone);
  if (OPEN_STAGES.includes(lead.stage)) lead.openKey = openKey(property, lead.phoneKey);
  if (d.follow_up_at !== undefined) lead.timeline.push({ text: d.follow_up_at ? `Follow-up set for ${new Date(d.follow_up_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}` : 'Follow-up cleared', actor: req.user._id });
  if (reassigned) lead.timeline.push({ text: 'Reassigned', actor: req.user._id });
  await lead.save().catch(duplicateLead);
  if (reassigned) await tellAssignee(req, lead);
  res.json({ data: input.shapeLead((await lead.populate(LEAD_POPULATE)).toObject()) });
}));

router.post('/organizations/:orgId/leads/:leadId/stage', org('lead.manage'), asyncHandler(async (req, res) => {
  const d = input.stage.parse(req.body);
  const lead = await fetch(req, RentalLead, req.params.leadId, 'Enquiry');
  if (lead.stage === 'booked') throw new HttpError(409, 'This enquiry has a booking. Cancel the booking to reopen it.');
  if (d.stage === 'lost' && !d.reason) throw new HttpError(422, 'Say why the enquiry was lost');
  const set = { stage: d.stage };
  const unset = {};
  if (d.stage === 'lost') {
    set.lostReason = d.reason;
    Object.assign(unset, { openKey: 1, followUpAt: 1 });
  } else {
    set.openKey = openKey(lead.property, lead.phoneKey);
    unset.lostReason = 1;
  }
  const saved = await RentalLead.findOneAndUpdate({ _id: lead._id, stage: lead.stage }, {
    $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}),
    $push: { timeline: { text: `Stage: ${lead.stage} → ${d.stage}${d.stage === 'lost' ? ` (${d.reason})` : ''}`.slice(0, 300), actor: req.user._id } },
  }, { new: true }).populate(LEAD_POPULATE).catch(duplicateLead);
  if (!saved) throw new HttpError(409, 'This enquiry changed meanwhile. Reload and try again.');
  if (d.stage === 'lost') await allocation.closeVisits(saved._id, 'Closed when the enquiry was lost');
  res.json({ data: input.shapeLead(saved.toObject()) });
}));

router.post('/organizations/:orgId/leads/:leadId/notes', org('lead.manage'), asyncHandler(async (req, res) => {
  const d = input.note.parse(req.body);
  const lead = await fetch(req, RentalLead, req.params.leadId, 'Enquiry');
  await RentalLead.updateOne({ _id: lead._id }, { $push: { notes: { $each: [{ text: d.text, author: req.user._id }], $slice: -200 } } });
  res.status(201).json({ message: 'Note added' });
}));

/** Moves the stage forward when a visit happens; never moves it back. */
async function advance(leadId, from, to, text, actor) {
  await RentalLead.updateOne({ _id: leadId, stage: { $in: from } }, { stage: to });
  await RentalLead.updateOne({ _id: leadId }, { $push: { timeline: { text, actor } } });
}
const visitTime = (v) => v.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

router.post('/organizations/:orgId/leads/:leadId/visits', org('lead.manage'), asyncHandler(async (req, res) => {
  const d = input.visit.parse(req.body);
  const lead = await fetch(req, RentalLead, req.params.leadId, 'Enquiry');
  if (lead.stage === 'lost') throw new HttpError(409, 'Reopen this enquiry before scheduling a visit');
  if (lead.stage === 'booked') throw new HttpError(409, 'This enquiry is already booked');
  const at = new Date(d.scheduled_at);
  if (at < new Date(Date.now() - 60 * 1000)) throw new HttpError(422, 'Choose a time in the future');
  await reachableProperty(req, String(lead.property));
  const visit = await RentalVisit.create({ organization: lead.organization, property: lead.property, lead: lead._id, scheduledAt: at, notes: d.notes, createdBy: req.user._id });
  await advance(lead._id, ['new', 'contacted', 'interested'], 'visit_scheduled', `Visit scheduled for ${visitTime(at)}`, req.user._id);
  res.status(201).json({ data: input.shapeVisit(visit.toObject()) });
}));

router.put('/organizations/:orgId/visits/:visitId', org('lead.manage'), asyncHandler(async (req, res) => {
  const d = input.visitChange.parse(req.body);
  const visit = await fetch(req, RentalVisit, req.params.visitId, 'Visit');
  if (visit.status !== 'scheduled') throw new HttpError(409, 'This visit is already closed');
  const set = defined({ status: d.status, outcome: d.outcome, notes: d.notes, scheduledAt: d.scheduled_at && new Date(d.scheduled_at) });
  // a new time must be ahead; re-sending the old one (to edit the notes) is fine
  if (!d.status && set.scheduledAt && set.scheduledAt < new Date(Date.now() - 60 * 1000)
    && Math.abs(set.scheduledAt - visit.scheduledAt) >= 60 * 1000) throw new HttpError(422, 'Choose a time in the future');
  if (d.status === 'completed' && (set.scheduledAt || visit.scheduledAt) > new Date(Date.now() + 12 * 3600 * 1000)) throw new HttpError(422, 'This visit has not happened yet');
  const saved = await RentalVisit.findOneAndUpdate({ _id: visit._id, status: 'scheduled' }, set, { new: true });
  if (!saved) throw new HttpError(409, 'This visit is already closed');
  if (saved.status === 'completed') await advance(saved.lead, ['new', 'contacted', 'interested', 'visit_scheduled'], 'visit_completed', 'Visit completed', req.user._id);
  else if (saved.status !== 'scheduled') {
    const another = await RentalVisit.exists({ lead: saved.lead, status: 'scheduled' });
    await advance(saved.lead, another ? [] : ['visit_scheduled'], 'contacted', saved.status === 'cancelled' ? 'Visit cancelled' : 'Did not come to the visit', req.user._id);
  } else if (set.scheduledAt) await advance(saved.lead, [], 'visit_scheduled', `Visit moved to ${visitTime(saved.scheduledAt)}`, req.user._id);
  res.json({ data: input.shapeVisit(saved.toObject()) });
}));

/* ------------------------------------- enquiries from a linked listing */

/** Marketplace enquiries about the listing this property was started from, that
 *  the organization owner received and has not imported yet. */
async function listingEnquiries(req) {
  const property = await reachableProperty(req, req.params.pid);
  const listing = property.listing && await Property.findOne({ _id: property.listing, user: req.ctx.organization.owner }).select('_id').lean();
  if (!listing) return { property, rows: [], linked: false };
  const done = await RentalLead.distinct('sourceLead', { organization: req.ctx.organization._id, sourceLead: { $ne: null } });
  const rows = await Lead.find({ property: listing._id, receiver: req.ctx.organization.owner, _id: { $nin: done } })
    .select('name phone email message createdAt').sort({ createdAt: -1 }).limit(100).lean();
  return { property, rows, linked: true };
}

router.get('/organizations/:orgId/properties/:pid/listing-enquiries', org('lead.manage'), asyncHandler(async (req, res) => {
  const { rows, linked } = await listingEnquiries(req);
  res.json({ linked, data: rows.map((l) => ({ id: String(l._id), name: l.name, phone: l.phone, message: l.message || '', created_at: l.createdAt })) });
}));

router.post('/organizations/:orgId/properties/:pid/listing-enquiries', org('lead.manage'), asyncHandler(async (req, res) => {
  const { ids } = input.importEnquiries.parse(req.body);
  const { property, rows } = await listingEnquiries(req);
  let imported = 0;
  let skipped = 0;
  for (const row of rows.filter((l) => ids.includes(String(l._id)))) {
    const phoneKey = keyOf(row.phone);
    try {
      await RentalLead.create({
        organization: req.ctx.organization._id, property: property._id, name: row.name, phone: row.phone, phoneKey, email: row.email,
        source: 'listing', sourceLead: row._id, openKey: openKey(property._id, phoneKey), createdBy: req.user._id,
        notes: row.message ? [{ text: row.message.slice(0, 1000), author: req.user._id, at: row.createdAt }] : [],
        timeline: [{ text: 'Imported from the listing’s enquiries', actor: req.user._id }],
      });
      imported += 1;
    } catch (e) {
      if (e.code !== 11000) throw e;
      skipped += 1;
    }
  }
  if (imported) await record(req, 'leads_imported', `${imported} enquiry(ies) imported from the listing`, { property: property._id });
  res.json({ imported, skipped });
}));

/* -------------------------------------------------------------- tenants */

const tenantFields = (d) => {
  const out = defined({
    name: d.name, phone: d.phone, email: d.email, gender: d.gender === '' ? null : d.gender,
    dateOfBirth: d.date_of_birth === '' ? null : d.date_of_birth, occupation: d.occupation, institution: d.institution,
    guardian: d.guardian, emergency: d.emergency,
  });
  if (d.phone) out.phoneKey = keyOf(d.phone);
  if (d.permanent_address !== undefined) out.permanentAddress = d.permanent_address ? sealText(d.permanent_address) : undefined;
  return out;
};
const PROFILE_FIELDS = {
  name: 'name', phone: 'phone', email: 'email', gender: 'gender', dateOfBirth: 'date of birth', occupation: 'occupation',
  institution: 'company or college', permanentAddress: 'permanent address', guardian: 'guardian', emergency: 'emergency contact',
};
/** A field's value as comparable text; empty, missing and blank groups are equal. */
function comparable(tenant, key) {
  const v = key === 'permanentAddress' ? openText(tenant.permanentAddress) : tenant[key];
  if (key === 'guardian' || key === 'emergency') return ['name', 'relation', 'phone'].map((k) => v?.[k] || '').join('|');
  return v instanceof Date ? v.toISOString() : String(v ?? '');
}
const duplicateTenant = (e) => { throw e.code === 11000 ? new HttpError(409, 'A tenant with this phone number is already registered in this organization') : e; };

router.get('/organizations/:orgId/tenants', org('tenant.view'), asyncHandler(async (req, res) => {
  const f = z.object({ q: z.string().trim().max(80).optional(), status: z.enum(c.TENANT_STATUSES).optional(), property: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(), sort: z.enum(['name', 'newest']).optional() }).passthrough().parse(query(req));
  const p = paginate(req.query);
  const filter = req.ctx.scope('properties');
  if (f.property) filter.properties = req.ctx.mayReach(f.property) ? f.property : null;
  if (f.status) filter.status = f.status;
  if (f.q) {
    const like = new RegExp(escapeRegex(f.q), 'i');
    filter.$or = [{ name: like }, { phone: like }, { email: like }];
  }
  const [rows, total] = await Promise.all([
    RentalTenant.find(filter).sort(f.sort === 'newest' ? { createdAt: -1, _id: -1 } : { name: 1, _id: 1 }).skip(p.offset).limit(p.limit).lean(),
    RentalTenant.countDocuments(filter),
  ]);
  const stays = await Stay.find({ tenant: { $in: rows.map((t) => t._id) }, status: 'active', ...req.ctx.scope('property') }).select('tenant label').lean();
  res.json(page(rows, total, p, (t) => ({ ...input.shapeTenant(t), current: stays.find((s) => String(s.tenant) === String(t._id))?.label || null })));
}));

router.post('/organizations/:orgId/tenants', org('tenant.manage'), asyncHandler(async (req, res) => {
  const d = input.tenant.parse(req.body);
  const property = await reachableProperty(req, d.property_id);
  const tenant = await RentalTenant.create({ ...tenantFields(d), organization: req.ctx.organization._id, properties: [property._id], createdBy: req.user._id }).catch(duplicateTenant);
  await record(req, 'tenant_added', `Tenant ${tenant.name} registered`, { property: property._id, tenant: tenant._id });
  res.status(201).json({ data: input.shapeTenant(tenant.toObject()) });
}));

/** The tenant behind an enquiry: the one already registered with that phone, or a new one. */
router.post('/organizations/:orgId/leads/:leadId/tenant', org('tenant.manage', 'lead.view'), asyncHandler(async (req, res) => {
  const lead = await fetch(req, RentalLead, req.params.leadId, 'Enquiry');
  let tenant = await RentalTenant.findOne({ organization: req.ctx.organization._id, phoneKey: lead.phoneKey });
  const existed = !!tenant;
  if (tenant && !tenant.properties.some((p) => req.ctx.mayReach(p))) {
    throw new HttpError(409, 'This number belongs to a tenant of another property. Ask the owner to continue.');
  }
  if (!tenant) {
    tenant = await RentalTenant.create({
      organization: req.ctx.organization._id, properties: [lead.property], name: lead.name, phone: lead.phone, phoneKey: lead.phoneKey,
      email: lead.email, lead: lead._id, createdBy: req.user._id,
    }).catch(duplicateTenant);
    await record(req, 'tenant_added', `Tenant ${tenant.name} registered from an enquiry`, { property: lead.property, tenant: tenant._id });
  }
  await RentalLead.updateOne({ _id: lead._id }, { tenant: tenant._id });
  res.status(existed ? 200 : 201).json({ data: input.shapeTenant(tenant.toObject()), existed });
}));

router.get('/organizations/:orgId/tenants/:tenantId', org('tenant.view'), asyncHandler(async (req, res) => {
  const tenant = await fetchTenant(req);
  const [stays, bookings, history] = await Promise.all([
    Stay.find({ tenant: tenant._id }).sort({ startDate: -1, createdAt: -1 }).lean(),
    Booking.find({ tenant: tenant._id }).sort({ createdAt: -1 }).populate('property', 'name').populate('room', 'number').populate('bed', 'number').lean(),
    RentalActivity.find({ organization: req.ctx.organization._id, tenant: tenant._id }).sort({ createdAt: -1, _id: -1 }).limit(50).populate('actor', 'name').lean(),
  ]);
  const mine = (row) => req.ctx.mayReach(row.property?._id || row.property);
  const show = req.ctx.can('pricing.view');
  res.json({
    data: { ...input.shapeTenant(tenant.toObject()), ...(req.ctx.can('tenant.manage') ? { profile: input.shapeProfile(tenant.toObject()) } : {}) },
    stays: stays.filter(mine).map((s) => input.shapeStay(s, show)),
    other_stays: stays.filter((s) => !mine(s)).length,
    bookings: bookings.filter(mine).map((b) => input.shapeBooking({ ...b, tenant: { _id: tenant._id, name: tenant.name } }, show)),
    history: history.filter((a) => !a.property || req.ctx.mayReach(a.property)).map((a) => ({ id: String(a._id), summary: a.summary, actor: a.actor?.name || '', at: a.createdAt })),
  });
}));

router.put('/organizations/:orgId/tenants/:tenantId', org('tenant.manage'), asyncHandler(async (req, res) => {
  const d = input.tenant.omit({ property_id: true }).partial().parse(req.body);
  const tenant = await fetchTenant(req);
  const before = tenant.toObject();
  tenant.set(tenantFields(d));
  const after = tenant.toObject();
  const changed = Object.keys(PROFILE_FIELDS).filter((k) => comparable(before, k) !== comparable(after, k)).map((k) => PROFILE_FIELDS[k]);
  await tenant.save().catch(duplicateTenant);
  // which fields, never their values: this history is wider read than the profile
  if (changed.length) await record(req, 'tenant_updated', `${tenant.name}: ${changed.join(', ')} updated`, { property: tenant.properties[0], tenant: tenant._id });
  res.json({ data: input.shapeTenant(tenant.toObject()) });
}));

/* ------------------------------------------------- documents and checks */

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 3 } });
const shapeDocument = (d) => ({ id: String(d._id), type: d.type, name: d.originalName, mime_type: d.mimeType, size: d.sizeBytes, uploaded_at: d.createdAt, uploaded_by: d.uploadedBy?.name || '' });
const documents = [org('tenant.view', 'tenant.documents'), asyncHandler(async (req, _res, next) => { req.tenant = await fetchTenant(req); next(); })];

async function documentOf(req) {
  const doc = isId(req.params.docId) ? await TenantDocument.findOne({ _id: req.params.docId, tenant: req.tenant._id }).lean() : null;
  if (!doc) throw new HttpError(404, 'Document not found');
  return doc;
}

/** A change to the identity papers puts an earlier verification back in question. */
async function recheck(tenant) {
  const any = await TenantDocument.exists({ tenant: tenant._id, type: { $in: ['id_proof', 'address_proof'] } });
  await RentalTenant.updateOne({ _id: tenant._id }, { kyc: { status: any ? 'submitted' : 'pending' } });
}

router.get('/organizations/:orgId/tenants/:tenantId/documents', documents, asyncHandler(async (req, res) => {
  const rows = await TenantDocument.find({ tenant: req.tenant._id }).sort({ createdAt: -1 }).populate('uploadedBy', 'name').lean();
  res.json({ data: rows.map(shapeDocument) });
}));

router.post('/organizations/:orgId/tenants/:tenantId/documents', documents, upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose a file to upload');
  const { type } = z.object({ type: z.enum(c.DOCUMENT_TYPES, { message: 'Choose the type of document' }) }).parse(req.body);
  const mimeType = assertSignature(req.file.buffer, req.file.mimetype);
  if ((await TenantDocument.countDocuments({ tenant: req.tenant._id })) >= MAX_DOCUMENTS) throw new HttpError(409, 'This tenant already has the maximum number of documents');
  const sealed = await saveDocument(req.file.buffer);
  let doc;
  try {
    doc = await TenantDocument.create({
      organization: req.ctx.organization._id, tenant: req.tenant._id, type, ...sealed,
      originalName: req.file.originalname.slice(0, 200), mimeType, sizeBytes: req.file.size, uploadedBy: req.user._id,
    });
  } catch (e) {
    await store.remove(store.PRIVATE_DOCUMENTS, sealed.fileKey).catch(() => {});
    throw e;
  }
  if (['id_proof', 'address_proof'].includes(type)) await recheck(req.tenant);
  await record(req, 'tenant_document_added', `${req.tenant.name}: ${type.replace(/_/g, ' ')} uploaded`, { property: req.tenant.properties[0], tenant: req.tenant._id });
  res.status(201).json({ data: shapeDocument(doc.toObject()) });
}));

router.get('/organizations/:orgId/tenants/:tenantId/documents/:docId/file', documents, asyncHandler(async (req, res) => {
  const doc = await documentOf(req);
  // recorded first: a file is never handed out unrecorded
  await record(req, 'tenant_document_viewed', `${req.tenant.name}: ${doc.type.replace(/_/g, ' ')} opened`, { property: req.tenant.properties[0], tenant: req.tenant._id });
  await sendDocument(res, doc);
}));

router.delete('/organizations/:orgId/tenants/:tenantId/documents/:docId', documents, asyncHandler(async (req, res) => {
  const doc = await documentOf(req);
  if (req.tenant.kyc?.status === 'verified') req.ctx.assert('tenant.verify');
  await TenantDocument.deleteOne({ _id: doc._id });
  await store.remove(store.PRIVATE_DOCUMENTS, doc.fileKey).catch((e) => console.error('[rental] file not removed:', e.message));
  if (['id_proof', 'address_proof'].includes(doc.type)) await recheck(req.tenant);
  await record(req, 'tenant_document_removed', `${req.tenant.name}: ${doc.type.replace(/_/g, ' ')} removed`, { property: req.tenant.properties[0], tenant: req.tenant._id });
  res.json({ message: 'Document removed' });
}));

router.post('/organizations/:orgId/tenants/:tenantId/kyc', org('tenant.view', 'tenant.verify'), asyncHandler(async (req, res) => {
  const d = input.kyc.parse(req.body);
  const tenant = await fetchTenant(req);
  if (d.status === 'verified' && !(await TenantDocument.exists({ tenant: tenant._id, type: 'id_proof' }))) throw new HttpError(409, 'Upload an identity proof before marking this verified');
  if (d.status === 'rejected' && !d.note) throw new HttpError(422, 'Say what is wrong');
  await RentalTenant.updateOne({ _id: tenant._id }, { kyc: { status: d.status, note: d.note || undefined, by: req.user._id, at: new Date() } });
  await record(req, 'tenant_kyc', `${tenant.name}: identity check ${d.status}`, { property: tenant.properties[0], tenant: tenant._id });
  res.json({ data: input.shapeTenant((await RentalTenant.findById(tenant._id).lean())) });
}));

/* ------------------------------------------------------ beds, bookings */

const beds = asyncHandler(async (req, _res, next) => {
  req.ctx = await access.organizationContext(req.user, req.params.orgId);
  if (!req.ctx.can('booking.manage') && !req.ctx.can('tenant.manage')) req.ctx.assert('booking.manage');
  next();
});

/** Beds that can be booked for a date, or moved into today. */
router.get('/organizations/:orgId/vacancies', beds, asyncHandler(async (req, res) => {
  const f = z.object({ property: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Choose a property'), for: z.enum(['booking', 'move']).optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(query(req));
  const property = await reachableProperty(req, f.property);
  if (property.status !== 'active') return res.json({ data: [], reason: 'This property is not active' });
  const advance = f.for === 'booking';
  const date = advance && f.date ? allocation.day(f.date) : allocation.today();
  const rows = await Bed.find({ property: property._id, ...allocation.claimable(date, { advance }) }).populate('room').populate('floor', 'name number status').lean();
  const show = req.ctx.can('pricing.view');
  res.json({
    data: rows.filter((b) => b.room?.status === 'active' && b.floor?.status !== 'inactive')
      .sort((a, b) => a.floor.number - b.floor.number || a.room.key.localeCompare(b.room.key) || a.key.localeCompare(b.key))
      .map((b) => ({
        id: String(b._id), floor: b.floor.name, room: b.room.number, bed: b.number, sharing: b.room.sharing, ac: !!b.room.ac,
        free_from: b.status === 'occupied' ? input.ymd(b.vacatingOn) : null,
        ...(show ? { rent: b.rent ?? b.room.rent ?? null, deposit: b.deposit ?? b.room.deposit ?? null } : {}),
      })),
  });
}));

const BOOKING_POPULATE = [{ path: 'tenant', select: 'name' }, { path: 'property', select: 'name' }, { path: 'room', select: 'number' }, { path: 'bed', select: 'number' }];
const sameProperty = (booking) => booking.property?._id || booking.property;

router.get('/organizations/:orgId/bookings', org('booking.view'), asyncHandler(async (req, res) => {
  const f = z.object({ status: z.enum(c.BOOKING_STATUSES).optional(), property: z.string().regex(/^[0-9a-fA-F]{24}$/).optional() }).passthrough().parse(query(req));
  const p = paginate(req.query);
  const filter = req.ctx.scope('property');
  if (f.property) filter.property = req.ctx.mayReach(f.property) ? f.property : null;
  if (f.status) filter.status = f.status;
  const [rows, total] = await Promise.all([
    Booking.find(filter).sort(f.status === 'confirmed' ? { moveInDate: 1, _id: 1 } : { createdAt: -1, _id: -1 }).skip(p.offset).limit(p.limit).populate(BOOKING_POPULATE).lean(),
    Booking.countDocuments(filter),
  ]);
  res.json(page(rows, total, p, (b) => input.shapeBooking(b, req.ctx.can('pricing.view'))));
}));

router.post('/organizations/:orgId/bookings', org('booking.manage'), asyncHandler(async (req, res) => {
  const d = priced(req, input.booking.parse(req.body));
  const tenant = await fetchTenant(req, d.tenant_id);
  const lead = d.lead_id ? await fetch(req, RentalLead, d.lead_id, 'Enquiry') : null;
  const { booking, place } = await allocation.book(req.ctx, tenant, { ...d, lead: lead?._id });
  await record(req, 'booking_made', `${tenant.name} booked ${place.label} from ${d.move_in_date}`, { property: place.property._id, tenant: tenant._id });
  res.status(201).json({ data: input.shapeBooking((await booking.populate(BOOKING_POPULATE)).toObject(), req.ctx.can('pricing.view')) });
}));

router.post('/organizations/:orgId/bookings/:bookingId/cancel', org('booking.manage'), asyncHandler(async (req, res) => {
  const { reason } = input.reason.parse(req.body);
  const booking = await fetch(req, Booking, req.params.bookingId, 'Booking', [{ path: 'tenant', select: 'name' }]);
  await allocation.cancelBooking(req.ctx, { _id: booking._id }, reason);
  await record(req, 'booking_cancelled', `Booking for ${booking.tenant?.name} cancelled: ${reason}`, { property: sameProperty(booking), tenant: booking.tenant?._id });
  res.json({ message: 'Booking cancelled' });
}));

router.post('/organizations/:orgId/bookings/:bookingId/check-in', org('tenant.manage'), asyncHandler(async (req, res) => {
  const d = input.arrival.parse(req.body);
  const booking = await fetch(req, Booking, req.params.bookingId, 'Booking');
  const { stay, place } = await allocation.checkIn(req.ctx, booking, { date: d.date, agreement: input.toAgreement(d.agreement) });
  const tenant = await RentalTenant.findById(booking.tenant).select('name').lean();
  await record(req, 'moved_in', `${tenant.name} moved in to ${place.label}`, { property: place.property._id, tenant: tenant._id });
  res.status(201).json({ data: input.shapeStay(stay.toObject(), req.ctx.can('pricing.view')) });
}));

/* ---------------------------------------------------------------- stays */

router.get('/organizations/:orgId/stays', org('tenant.view'), asyncHandler(async (req, res) => {
  const f = z.object({ view: z.enum(['current', 'notice', 'ended']).optional() }).passthrough().parse(query(req));
  const p = paginate(req.query);
  const filter = { ...req.ctx.scope('property'), status: f.view === 'ended' ? 'ended' : 'active' };
  if (f.view === 'notice') filter.expectedMoveOut = { $ne: null };
  const [rows, total] = await Promise.all([
    Stay.find(filter).sort(f.view === 'notice' ? { expectedMoveOut: 1 } : f.view === 'ended' ? { endDate: -1 } : { startDate: -1, _id: -1 }).skip(p.offset).limit(p.limit).populate('tenant', 'name').lean(),
    Stay.countDocuments(filter),
  ]);
  res.json(page(rows, total, p, (s) => input.shapeStay(s, req.ctx.can('pricing.view'))));
}));

router.post('/organizations/:orgId/tenants/:tenantId/move-in', org('tenant.manage'), asyncHandler(async (req, res) => {
  const d = priced(req, input.moveIn.parse(req.body));
  const tenant = await fetchTenant(req);
  const { stay, place } = await allocation.moveIn(req.ctx, tenant, { ...d, agreement: input.toAgreement(d.agreement) });
  await record(req, 'moved_in', `${tenant.name} moved in to ${place.label}`, { property: place.property._id, tenant: tenant._id });
  res.status(201).json({ data: input.shapeStay(stay.toObject(), req.ctx.can('pricing.view')) });
}));

const stayRoute = (work) => [org('tenant.manage'), asyncHandler(async (req, res) => {
  const stay = await fetch(req, Stay, req.params.stayId, 'Stay');
  const tenant = await RentalTenant.findById(stay.tenant).select('name').lean();
  const done = await work(req, stay, (action, text, property = stay.property) => record(req, action, `${tenant.name}: ${text}`, { property, tenant: tenant._id }));
  res.json({ data: input.shapeStay(done.toObject(), req.ctx.can('pricing.view')) });
})];

router.post('/organizations/:orgId/stays/:stayId/notice', stayRoute(async (req, stay, say) => {
  const d = input.notice.parse(req.body);
  const saved = await allocation.giveNotice(stay, d.expected_move_out);
  await say('notice_given', `notice given, leaving ${d.expected_move_out}`);
  return saved;
}));

router.delete('/organizations/:orgId/stays/:stayId/notice', stayRoute(async (_req, stay, say) => {
  const saved = await allocation.withdrawNotice(stay);
  await say('notice_withdrawn', 'notice withdrawn');
  return saved;
}));

router.post('/organizations/:orgId/stays/:stayId/move-out', stayRoute(async (req, stay, say) => {
  const saved = await allocation.moveOut(stay, input.departure.parse(req.body));
  await say('moved_out', `moved out of ${saved.label}`);
  return saved;
}));

router.post('/organizations/:orgId/stays/:stayId/transfer', stayRoute(async (req, stay, say) => {
  const d = priced(req, input.transfer.parse(req.body));
  const { stay: next, place } = await allocation.transfer(req.ctx, stay, d);
  await say('transferred', `moved from ${stay.label} to ${place.label}`, place.property._id);
  if (String(place.property._id) !== String(stay.property)) await say('transferred', `left for ${place.property.name}`);
  return next;
}));

router.put('/organizations/:orgId/stays/:stayId/agreement', stayRoute(async (req, stay, say) => {
  const d = input.agreement.parse(req.body);
  stay.agreement = input.toAgreement(d);
  await stay.save();
  await say('agreement_updated', 'agreement record updated');
  return stay;
}));

/** Who has stayed in a bed. */
router.get('/organizations/:orgId/beds/:bedId/history', org('tenant.view'), asyncHandler(async (req, res) => {
  const bed = await fetch(req, Bed, req.params.bedId, 'Bed');
  const rows = await Stay.find({ bed: bed._id }).sort({ startDate: -1, createdAt: -1 }).limit(100).populate('tenant', 'name').lean();
  res.json({ data: rows.map((s) => input.shapeStay(s, req.ctx.can('pricing.view'))) });
}));

/* ------------------------------------------------------- what needs doing */

router.get('/organizations/:orgId/today', org(), asyncHandler(async (req, res) => {
  const scope = () => req.ctx.scope('property');
  const soon = new Date(allocation.today().getTime() + 7 * 24 * 3600 * 1000);
  const out = {};
  if (req.ctx.can('lead.view')) {
    const open = { ...scope(), stage: { $in: OPEN_STAGES }, $and: await notArchived(req.ctx) };
    out.open_enquiries = await RentalLead.countDocuments(open);
    out.overdue_follow_ups = await RentalLead.countDocuments({ ...open, followUpAt: { $lt: new Date() } });
    out.upcoming_visits = await RentalVisit.countDocuments(await openVisits(req.ctx));
  }
  if (req.ctx.can('booking.view')) out.move_ins_due = await Booking.countDocuments({ ...scope(), status: 'confirmed', moveInDate: { $lte: soon } });
  if (req.ctx.can('tenant.view')) {
    out.current_tenants = await Stay.countDocuments({ ...scope(), status: 'active' });
    out.move_outs_due = await Stay.countDocuments({ ...scope(), status: 'active', expectedMoveOut: { $ne: null, $lte: soon } });
  }
  res.json({ data: out });
}));

module.exports = router;
