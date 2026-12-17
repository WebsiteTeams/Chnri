const router = require('express').Router();
const { primaryClientOrigin } = require('../config/origins');
const { z } = require('zod');
const mongoose = require('mongoose');
const Property = require('../models/Property');
const Project = require('../models/Project');
const ServiceOffering = require('../models/ServiceOffering');
const Lead = require('../models/Lead');
const User = require('../models/User');
const SiteVisit = require('../models/SiteVisit');
const VisitFeedback = require('../models/VisitFeedback');
const { contactAllowed } = require('../services/listingAccess');
const Favorite = require('../models/Favorite');
const SavedSearch = require('../models/SavedSearch');
const Notification = require('../models/Notification');
const Outbox = require('../models/Outbox');
const PriceHistory = require('../models/PriceHistory');
const LeadDocument = require('../models/LeadDocument');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { asyncHandler, nn, HttpError, objectId } = require('../utils/helpers');
const leadNotes = require('../services/leadNotes');
const { enquirableProperty, openLead, requireConsent, consentField } = require('../services/enquiry');
const { leadSubmission, contactReveal } = require('../middleware/rateLimits');
const visitTime = require('../services/visitTime');
const flows = require('../services/flows');
const leadEngine = require('../services/leadEngine');
const recommend = require('../services/recommend');
const notify = require('../services/notify');

router.get('/flows/:name', asyncHandler(async (req, res) => {
  const flow = flows.getFlow(req.params.name);
  if (!flow) throw new HttpError(404, 'Unknown flow');
  res.json({ data: flow });
}));

router.post('/qualify', leadSubmission, optionalAuth, asyncHandler(async (req, res) => {
  const d = z.object({
    consent: consentField(),
    name: z.string().min(2, 'Enter your name').max(120),
    phone: z.string().regex(/^[0-9]{10}$/, 'Enter a valid 10 digit mobile number'),
    email: z.string().email().optional().or(z.literal('')),
    property_id: objectId('Invalid property').optional(),
    pref_purpose: z.enum(['sale', 'rent', 'pg', 'lease']).optional(),
    pref_bhk: z.string().max(20).optional().or(z.literal('')),
    pref_city: z.string().max(80).optional().or(z.literal('')),
    pref_locality: z.string().max(120).optional().or(z.literal('')),
    budget_min: z.coerce.number().int().min(0).optional(),
    budget_max: z.coerce.number().int().min(0).optional(),
    timeline: z.enum(['immediate', '1-3-months', '3-6-months', 'just-looking']).optional(),
    finance: z.enum(['loan', 'self', 'not-sure']).optional(),
    message: z.string().max(1000).optional().or(z.literal('')),
  }).parse(req.body);
  requireConsent(d);

  let receiver_id = null;
  let source = 'contact';
  if (d.property_id) {
    const p = await enquirableProperty(d.property_id);
    receiver_id = p.user; source = 'property';
  } else {
    const admin = await User.findOne({ role: 'admin' }).select('_id').lean();
    if (!admin) throw new HttpError(400, 'No recipient available');
    receiver_id = admin._id;
  }

  const summary = [
    d.pref_bhk ? `${d.pref_bhk} BHK` : null,
    d.pref_purpose ? `to ${d.pref_purpose === 'sale' ? 'buy' : d.pref_purpose}` : null,
    d.pref_locality || d.pref_city ? `in ${[d.pref_locality, d.pref_city].filter(Boolean).join(', ')}` : null,
    d.budget_max ? `budget up to ${notify.money(d.budget_max)}` : null,
    d.timeline ? `timeline: ${d.timeline.replace(/-/g, ' ')}` : null,
  ].filter(Boolean).join(', ');

  // one open lead per person per listing — a repeat is merged into it
  const { lead, created } = await openLead({
    receiver: receiver_id,
    sender: req.user ? req.user._id : null,
    property: d.property_id ? new mongoose.Types.ObjectId(d.property_id) : null,
    name: d.name,
    email: nn(d.email),
    phone: d.phone,
    message: d.message || `Requirement: ${summary}`,
    source,
    prefPurpose: d.pref_purpose,
    prefBhk: nn(d.pref_bhk),
    prefCity: nn(d.pref_city),
    prefLocality: nn(d.pref_locality),
    budgetMin: nn(d.budget_min),
    budgetMax: nn(d.budget_max),
    timeline: d.timeline,
    finance: d.finance,
    ...(d.consent ? { consentAt: new Date() } : {}),
  }, { channel: 'chatbot' });
  if (!created) {
    // keep what they told us this time on the lead they already have
    const latest = Object.fromEntries(Object.entries({
      prefPurpose: d.pref_purpose, prefBhk: nn(d.pref_bhk), prefCity: nn(d.pref_city), prefLocality: nn(d.pref_locality),
      budgetMin: nn(d.budget_min), budgetMax: nn(d.budget_max), timeline: d.timeline, finance: d.finance,
    }).filter(([, v]) => v !== undefined && v !== null));
    if (Object.keys(latest).length) await Lead.findByIdAndUpdate(lead._id, { $set: latest });
    await leadNotes.addNote(lead._id, { text: `Enquired again: ${d.message || `Requirement: ${summary}`}`.slice(0, 1000) });
  }

  const scored = await leadEngine.processLead(lead._id.toString());

  // The lister manages this lead themselves (GET /leads/mine) — give them
  // the enquirer's name/phone right here and link straight to the board.
  if (created) await notify.notify({
    user_id: receiver_id, kind: 'system',
    title: 'New enquiry on your listing',
    body: `${d.name} (${d.phone}) is interested — tap to follow up.`,
    link: '/dashboard/leads', property_id: d.property_id || null,
  });

  const leadRow = await Lead.findById(lead._id).lean();
  const { items } = await recommend.forLead(leadRow, 4);

  res.status(created ? 201 : 200).json({
    data: {
      lead_id: lead._id,
      summary,
      temperature: scored?.temperature,
      matches: items,
      message: 'Thanks! Your requirement is with the right person — expect a call shortly.',
    },
  });
}));

// The visit times still open on a day, from the server's clock (India time).
router.get('/visit-times', asyncHandler(async (req, res) => {
  const date = String(req.query.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(422, 'Pick a date');
  res.json({ data: { date, times: visitTime.timesFor(date), open: '09:00', close: '18:00' } });
}));

router.post('/visit', leadSubmission, optionalAuth, asyncHandler(async (req, res) => {
  const d = z.object({
    property_id: objectId('Invalid property'),
    name: z.string().min(2).max(120),
    phone: z.string().regex(/^[0-9]{10}$/, 'Enter a valid 10 digit mobile number'),
    email: z.string().email().optional().or(z.literal('')),
    visit_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date')
      .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 'Pick a real date'),
    visit_time: z.string().regex(/^\d{2}:\d{2}$/, 'Pick a time').optional(),
    slot: z.enum(['morning', 'afternoon', 'evening']).optional(),
    notes: z.string().max(500).optional().or(z.literal('')),
    consent: consentField(),
  }).refine((v) => v.visit_time || v.slot, { message: 'Pick a time', path: ['visit_time'] }).parse(req.body);
  requireConsent(d);
  if (d.visit_time) {
    const problem = visitTime.timeProblem(d.visit_on, d.visit_time);
    if (problem) throw new HttpError(422, problem);
    d.slot = visitTime.slotOf(d.visit_time);
  }
  const when = d.visit_time ? `${d.visit_on} at ${d.visit_time}` : `${d.visit_on} (${d.slot})`;

  const property = await enquirableProperty(d.property_id, 'user title slug locality city');

  const today = visitTime.istNow().date;
  if (d.visit_on < today) throw new HttpError(422, 'Pick a date in the future');

  const dupe = await SiteVisit.findOne({ property: property._id, phone: d.phone, visitOn: new Date(d.visit_on) }).select('_id').lean();
  if (dupe) throw new HttpError(409, 'You already have a visit booked for this property on that day');

  const visitNote = `Site visit requested for ${when}.${d.notes ? ` Note: ${d.notes}` : ''}`;
  const { lead: leadRow, created: leadCreated } = await openLead({
    receiver: property.user,
    sender: req.user ? req.user._id : null,
    property: property._id,
    name: d.name,
    email: nn(d.email),
    phone: d.phone,
    message: visitNote,
    source: 'property',
    status: 'visit-scheduled',
    ...(d.consent ? { consentAt: new Date() } : {}),
  }, { channel: 'chatbot' });
  if (!leadCreated) {
    // they already had an open enquiry here: the visit moves that lead forward
    await leadNotes.addNote(leadRow._id, { text: visitNote, statusAfter: 'visit-scheduled' });
    if (['new', 'contacted'].includes(leadRow.status)) await Lead.findByIdAndUpdate(leadRow._id, { status: 'visit-scheduled' });
  }

  const visit = await SiteVisit.create({
    property: property._id,
    lead: leadRow._id,
    host: property.user,
    visitor: req.user ? req.user._id : null,
    name: d.name,
    phone: d.phone,
    email: nn(d.email),
    visitOn: new Date(d.visit_on),
    visitTime: d.visit_time,
    slot: d.slot,
    notes: nn(d.notes),
  });

  await leadEngine.processLead(leadRow._id.toString());

  await notify.notify({
    user_id: property.user, kind: 'visit',
    title: `Site visit requested — ${d.name}`,
    body: `${property.title} on ${when}. Confirm or suggest another time.`,
    link: '/dashboard/visits', property_id: property._id,
  });

  const body = `Hi ${d.name}, your site visit request for "${property.title}" on ${when} `
    + `has been sent to the advertiser. You'll get a confirmation shortly. — RNI Realestate`;
  await notify.queueMessage({
    channel: 'whatsapp', to: d.phone, body, template: 'visit-request',
    lead_id: leadRow._id, property_id: property._id,
  });
  if (d.email) {
    await notify.queueMessage({
      channel: 'email', to: d.email, subject: `Site visit requested — ${property.title}`,
      body, template: 'visit-request', lead_id: leadRow._id, property_id: property._id,
    });
  }

  res.status(201).json({
    data: {
      visit_id: visit._id,
      status: 'requested',
      whatsapp_link: notify.whatsappLink(d.phone, body),
      message: `Visit requested for ${when}. The advertiser will confirm shortly.`,
    },
  });
}));

const visitIdParam = (req) => {
  if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) throw new HttpError(404, 'Visit not found');
  return req.params.id;
};

// Who may move a visit where. A finished, cancelled or missed visit is final,
// so a cancelled booking can never be turned into one that takes feedback.
const VISIT_MOVES = {
  requested: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled', 'no-show'],
  completed: [],
  cancelled: [],
  'no-show': [],
};
const visitorLink = async (visitorId) => {
  const visitor = await User.findById(visitorId).select('role').lean();
  return visitor?.role === 'buyer' ? '/account/visits' : '/dashboard/visits';
};
const day = (date) => new Date(date).toISOString().slice(0, 10);

/** A visit as its host or its visitor sees it. The advertiser's lead record
 *  is not included: a visitor has no business reading the notes on it. */
function shapeVisit(v, feedback, userId) {
  const isHost = String(v.host) === String(userId);
  const isVisitor = !!v.visitor && String(v.visitor) === String(userId);
  const property = v.property && v.property.title ? v.property : null; // null once the listing is deleted
  return {
    id: String(v._id),
    role: isHost ? 'host' : 'visitor',
    host_id: String(v.host),
    visitor_id: v.visitor ? String(v.visitor) : null,
    property_id: property ? String(property._id) : null,
    property_slug: property?.slug || null,
    property_title: property?.title || 'Listing no longer available',
    property_cover_image: property?.coverImage || null,
    property_locality: property?.locality || null,
    property_city: property?.city || null,
    property_available: !!property,
    name: v.name,
    phone: v.phone,
    email: v.email || null,
    visit_on: day(v.visitOn),
    visit_time: v.visitTime || null,
    slot: v.slot,
    status: v.status,
    notes: v.notes || null,
    rating: feedback?.rating ?? null,
    interested: feedback?.interested ?? null,
    feedback: feedback ? {
      rating: feedback.rating, interested: feedback.interested, liked: feedback.liked || null,
      concerns: feedback.concerns || null, comments: feedback.comments || null, created_at: feedback.createdAt,
    } : null,
    can_feedback: isVisitor && v.status === 'completed' && !feedback,
    created_at: v.createdAt,
  };
}

router.get('/visits', requireAuth, asyncHandler(async (req, res) => {
  const rows = await SiteVisit.find({
    $or: [{ host: req.user._id }, { visitor: req.user._id }],
  })
    .populate('property', 'title slug coverImage locality city')
    .sort({ visitOn: -1, createdAt: -1 })
    .limit(300)
    .lean();

  const feedbacks = await VisitFeedback.find({ visit: { $in: rows.map((v) => v._id) } }).lean();
  const byVisit = Object.fromEntries(feedbacks.map((f) => [String(f.visit), f]));

  res.json({ data: rows.map((v) => shapeVisit(v, byVisit[String(v._id)], req.user._id)) });
}));

router.patch('/visits/:id', requireAuth, asyncHandler(async (req, res) => {
  const { status } = z.object({
    status: z.enum(['confirmed', 'completed', 'cancelled', 'no-show']),
  }).parse(req.body);

  const visit = await SiteVisit.findById(visitIdParam(req)).lean();
  if (!visit) throw new HttpError(404, 'Visit not found');
  if (String(visit.host) !== String(req.user._id) && req.user.role !== 'admin') {
    throw new HttpError(403, 'Only the advertiser can update this visit');
  }
  if (!VISIT_MOVES[visit.status]?.includes(status)) {
    throw new HttpError(409, `A ${visit.status} visit cannot be marked ${status}`);
  }

  // only from the status just read, so two clicks cannot both apply
  const done = await SiteVisit.updateOne({ _id: visit._id, status: visit.status }, { status });
  if (!done.matchedCount) throw new HttpError(409, 'This visit was just updated. Reload and try again.');

  // a lead waiting on this visit moves back once no visit is left open on it
  if (visit.lead && ['cancelled', 'no-show'].includes(status)) {
    const stillOpen = await SiteVisit.exists({ lead: visit.lead, status: { $in: ['requested', 'confirmed'] } });
    if (!stillOpen) {
      await Lead.updateOne(
        { _id: visit.lead, status: 'visit-scheduled' },
        {
          status: 'contacted',
          $push: { notes: { text: `Site visit on ${day(visit.visitOn)} marked ${status}`, author: req.user._id, statusAfter: 'contacted' } },
        }
      );
    }
  }

  if (status === 'confirmed') {
    const body = `Good news ${visit.name} — your site visit is confirmed for ${day(visit.visitOn)} ${visit.visitTime ? `at ${visit.visitTime}` : `(${visit.slot})`}.`;
    await notify.queueMessage({
      channel: 'whatsapp', to: visit.phone, body, template: 'visit-confirmed',
      lead_id: visit.lead, property_id: visit.property, created_by: req.user._id,
    });
    if (visit.visitor) {
      await notify.notify({
        user_id: visit.visitor, kind: 'visit', title: 'Site visit confirmed',
        body, link: await visitorLink(visit.visitor), property_id: visit.property,
      });
    }
  }

  if (status === 'completed' && visit.visitor) {
    await notify.notify({
      user_id: visit.visitor, kind: 'feedback', title: 'How was the visit?',
      body: 'Tell us what you thought — it helps us send better matches.',
      link: await visitorLink(visit.visitor), property_id: visit.property,
    });
  }

  res.json({ data: { status } });
}));

/** Feedback comes only from the signed-in person who booked the visit, once,
 *  after it happened. It is recorded and passed to the advertiser; it never
 *  changes a lead — that stays the advertiser's decision. */
router.post('/visits/:id/feedback', requireAuth, asyncHandler(async (req, res) => {
  const d = z.object({
    rating: z.coerce.number().int().min(1).max(5),
    interested: z.enum(['yes', 'maybe', 'no']),
    liked: z.string().trim().max(400).optional().or(z.literal('')),
    concerns: z.string().trim().max(400).optional().or(z.literal('')),
    comments: z.string().trim().max(2000).optional().or(z.literal('')),
  }).parse(req.body);

  const visit = await SiteVisit.findById(visitIdParam(req)).lean();
  if (!visit) throw new HttpError(404, 'Visit not found');
  if (!visit.visitor || String(visit.visitor) !== String(req.user._id)) {
    throw new HttpError(403, 'Only the person who booked this visit can leave feedback');
  }
  if (visit.status !== 'completed') throw new HttpError(409, 'Feedback opens once the visit is marked completed');

  try {
    // the unique index on `visit` is what stops a second submission
    await VisitFeedback.init();
    await VisitFeedback.create({
      visit: visit._id, rating: d.rating, interested: d.interested,
      liked: nn(d.liked), concerns: nn(d.concerns), comments: nn(d.comments),
    });
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'You have already left feedback for this visit');
    throw e;
  }

  await notify.notify({
    user_id: visit.host, kind: 'feedback',
    title: `Visit feedback: ${d.rating}★ from ${visit.name}`.slice(0, 200),
    body: `Interested: ${d.interested}.${d.concerns ? ` Concern: ${d.concerns}` : ''}`,
    link: '/dashboard/visits', property_id: visit.property,
  });

  res.status(201).json({ data: { message: 'Thanks — that helps a lot.' } });
}));

router.get('/recommend/property/:id', asyncHandler(async (req, res) => {
  const p = await Property.findById(req.params.id).select('id city locality purpose propertyType bhk price').lean();
  if (!p) throw new HttpError(404, 'Property not found');
  res.json({ data: await recommend.forProperty(p, 6) });
}));

router.get('/recommend/me', requireAuth, asyncHandler(async (req, res) => {
  res.json({ data: await recommend.forUser(req.user._id.toString(), 6) });
}));

router.get('/recommend/lead/:id', requireAuth, asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id).lean();
  if (!lead) throw new HttpError(404, 'Lead not found');
  if (lead.receiver.toString() !== req.user._id.toString() && lead.assignedTo?.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
    throw new HttpError(403, 'Not your lead');
  }
  res.json({ data: await recommend.forLead(lead, 6) });
}));

router.get('/documents/checklist', (req, res) => {
  const purpose = ['sale', 'rent', 'pg', 'lease'].includes(req.query.purpose) ? req.query.purpose : 'sale';
  res.json({ data: { purpose, ...flows.docChecklist(purpose) } });
});

router.get('/documents/lead/:id', requireAuth, asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id).lean();
  if (!lead) throw new HttpError(404, 'Lead not found');
  if (lead.receiver.toString() !== req.user._id.toString() && lead.assignedTo?.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
    throw new HttpError(403, 'Not your lead');
  }

  const saved = await LeadDocument.find({ lead: lead._id }).lean();
  const byKey = Object.fromEntries(saved.map((d) => [d.docKey, d]));
  const { buyer } = flows.docChecklist(lead.prefPurpose || 'sale');

  res.json({
    data: buyer.map((d) => ({
      ...d,
      status: byKey[d.key]?.status || 'pending',
      note: byKey[d.key]?.note || null,
    })),
  });
}));

router.put('/documents/lead/:id', requireAuth, asyncHandler(async (req, res) => {
  const d = z.object({
    doc_key: z.string().max(60),
    label: z.string().max(160),
    status: z.enum(['pending', 'received', 'verified', 'waived']),
    note: z.string().max(300).optional().or(z.literal('')),
  }).parse(req.body);

  const lead = await Lead.findById(req.params.id).lean();
  if (!lead) throw new HttpError(404, 'Lead not found');
  if (lead.receiver.toString() !== req.user._id.toString() && lead.assignedTo?.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
    throw new HttpError(403, 'Not your lead');
  }

  await LeadDocument.findOneAndUpdate(
    { lead: lead._id, docKey: d.doc_key },
    { docKey: d.doc_key, label: d.label, status: d.status, note: nn(d.note) },
    { upsert: true, new: true }
  );

  res.json({ data: { doc_key: d.doc_key, status: d.status } });
}));

router.get('/contact/property/:id', contactReveal, asyncHandler(async (req, res) => {
  // the same rule as the enquiry form: unapproved → 404, closed → 409
  await enquirableProperty(req.params.id);
  const p = await Property.findById(req.params.id)
    .populate('user', 'name phone role status')
    .select('user status title slug price locality city')
    .lean();
  if (!p?.user?.phone || !contactAllowed(p, p.user)) {
    throw new HttpError(409, 'Contact details are not available for this listing');
  }

  const url = `${primaryClientOrigin()}/property/${p.slug || p._id}`;
  const enquiry = `Hi ${p.user.name}, I saw "${p.title}" (${notify.money(p.price)}) `
    + `in ${p.locality}, ${p.city} on RNI Realestate. Is it still available?\n${url}`;
  const visitAsk = `Hi ${p.user.name}, I'd like to arrange a site visit for "${p.title}" in ${p.locality}. `
    + `Which day this week works for you?`;

  res.json({
    data: {
      phone: p.user.phone,
      call_link: `tel:${p.user.phone}`,
      templates: [
        { key: 'enquiry', label: 'Is it available?', link: notify.whatsappLink(p.user.phone, enquiry) },
        { key: 'visit', label: 'Arrange a site visit', link: notify.whatsappLink(p.user.phone, visitAsk) },
        { key: 'price', label: 'Is the price negotiable?', link: notify.whatsappLink(p.user.phone, `Hi ${p.user.name}, is the price for "${p.title}" negotiable?`) },
      ],
    },
  });
}));

router.get('/followups', requireAuth, asyncHandler(async (req, res) => {
  const rows = await Lead.find({
    receiver: req.user._id,
    status: { $in: ['new', 'contacted'] },
    followupCount: { $lt: 3 },
    $or: [
      { lastFollowupAt: { $lt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } },
      { lastFollowupAt: null, createdAt: { $lt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } },
    ],
  })
    .populate('property', 'title slug')
    .populate('receiver', 'name')
    .sort({ temperature: -1, score: -1 })
    .limit(50)
    .lean();

  res.json({
    data: rows.map((l) => ({
      lead_id: l._id, name: l.name, phone: l.phone, email: l.email,
      temperature: l.temperature, score: l.score,
      property_title: l.property?.title,
      draft: notify.followupText(l),
      whatsapp_link: notify.whatsappLink(l.phone, notify.followupText(l)),
    })),
  });
}));

router.post('/message', requireAuth, asyncHandler(async (req, res) => {
  const d = z.object({
    lead_id: objectId('Invalid lead'),
    channel: z.enum(['email', 'whatsapp']),
    subject: z.string().max(240).optional().or(z.literal('')),
    body: z.string().min(2).max(4000),
  }).parse(req.body);

  const lead = await Lead.findById(d.lead_id).lean();
  if (!lead) throw new HttpError(404, 'Lead not found');
  if (lead.receiver.toString() !== req.user._id.toString() && lead.assignedTo?.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
    throw new HttpError(403, 'Not your lead');
  }
  const to = d.channel === 'email' ? lead.email : lead.phone;
  if (!to) throw new HttpError(422, `This lead has no ${d.channel === 'email' ? 'email address' : 'phone number'}`);

  const id = await notify.queueMessage({
    channel: d.channel, to, subject: nn(d.subject), body: d.body,
    template: 'manual', lead_id: lead._id, property_id: lead.property, created_by: req.user._id, priority: 10,
  });
  await Lead.findByIdAndUpdate(lead._id, { $inc: { followupCount: 1 }, lastFollowupAt: new Date() });

  // send THIS message now, whatever is queued ahead of it; a background run cannot send it twice
  const result = (await notify.dispatchOne(id)) || { sent: 0, skipped: 0, failed: 0, retry: 0 };
  const row = await Outbox.findById(id).lean();

  res.status(201).json({
    data: {
      outbox_id: id,
      status: row?.status,
      note: row?.error,
      whatsapp_link: d.channel === 'whatsapp' ? notify.whatsappLink(to, d.body) : null,
      delivery: result,
    },
  });
}));

/** Admin: send what is waiting, in controlled batches. `limit` per call (1-500); call again while `remaining` > 0. */
router.post('/outbox/flush', requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role !== 'admin') throw new HttpError(403, 'Only admin accounts can do this');
  const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(500).optional() }).parse(req.body || {});
  res.json({ data: await notify.flushOutbox(limit) });
}));

router.get('/outbox', requireAuth, asyncHandler(async (req, res) => {
  const rows = await Outbox.find({
    $or: [{ createdBy: req.user._id }, { lead: { $in: await Lead.find({ receiver: req.user._id }).select('_id').lean().then((l) => l.map((x) => x._id)) } }],
  })
    .populate('lead', 'name')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.json({
    data: rows,
    channels: { email: notify.smtpConfigured(), whatsapp: notify.whatsappConfigured() },
  });
}));

router.get('/saved-searches', requireAuth, asyncHandler(async (req, res) => {
  const rows = await SavedSearch.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
  res.json({ data: rows.map((r) => ({ ...r, params: typeof r.params === 'string' ? JSON.parse(r.params) : r.params })) });
}));

router.post('/saved-searches', requireAuth, asyncHandler(async (req, res) => {
  const d = z.object({
    label: z.string().min(2).max(160),
    params: z.record(z.union([z.string(), z.number(), z.boolean()])),
    alerts: z.boolean().optional(),
  }).parse(req.body);

  const c = await SavedSearch.countDocuments({ user: req.user._id });
  if (c >= 20) throw new HttpError(422, 'You can save up to 20 searches');

  const r = await SavedSearch.create({
    user: req.user._id,
    label: d.label,
    params: d.params,
    alerts: d.alerts !== false,
  });
  res.status(201).json({ data: { id: r._id } });
}));

router.delete('/saved-searches/:id', requireAuth, asyncHandler(async (req, res) => {
  await SavedSearch.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  res.json({ message: 'Saved search removed' });
}));

router.get('/notifications', requireAuth, asyncHandler(async (req, res) => {
  const [rows, unreadAgg] = await Promise.all([
    Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(60).lean(),
    Notification.aggregate([
      { $match: { user: req.user._id, readAt: null } },
      { $count: 'unread' },
    ]),
  ]);
  // aggregate() resolves to an array (empty when nothing matches) — index into
  // it rather than destructuring it directly as an object.
  const unread = unreadAgg[0]?.unread || 0;
  res.json({
    data: rows.map((n) => ({
      id: String(n._id),
      kind: n.kind,
      title: n.title,
      body: n.body,
      link: n.link,
      read_at: n.readAt,
      created_at: n.createdAt,
    })),
    unread,
  });
}));

router.post('/notifications/read', requireAuth, asyncHandler(async (req, res) => {
  await Notification.updateMany({ user: req.user._id, readAt: null }, { readAt: new Date() });
  res.json({ message: 'Marked as read' });
}));

router.post('/run/:job', requireAuth, asyncHandler(async (req, res) => {
  // These jobs message leads across every lister — never something a customer account may trigger.
  if (req.user.role !== 'admin') throw new HttpError(403, 'Only admin accounts can do this');
  const dryRun = req.query.dry === '1';
  const jobs = {
    followup: notify.runFollowupBot,
    'price-alert': notify.runPriceAlertBot,
    'new-listing': notify.runNewListingBot,
  };
  const job = jobs[req.params.job];
  if (!job) throw new HttpError(404, 'Unknown job');
  res.json({ data: await job({ dryRun }) });
}));

module.exports = router;
