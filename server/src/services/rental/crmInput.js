// What enquiry, tenant, booking and stay requests may contain, and what goes
// back out. Unknown keys are dropped, so status and ownership fields cannot be
// sent in.
const { z } = require('zod');
const m = require('../../models/rentalTenancy');
const { objectId } = require('../../utils/helpers');
const { openText } = require('../../utils/fileCrypto');
const { today } = require('./allocation');

const text = (max) => z.string().trim().max(max, `Keep this under ${max} characters`);
const required = (max, message) => text(max).min(1, message);
const optional = (max) => text(max).nullable().optional();
const email = z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email').max(160)]).nullable().optional();
const phoneText = z.string().trim().regex(/^[0-9+()\-\s]{7,20}$/, 'Enter a valid phone number');
const phone = phoneText.refine((v) => v.replace(/\D/g, '').length >= 7, 'Enter a valid phone number');
const money = z.number({ invalid_type_error: 'Enter an amount of 0 or more' }).min(0, 'Enter an amount of 0 or more').max(100000000).nullable().optional();
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const date = (message = 'Choose a date') => z.string({ required_error: message }).refine(isDay, message);
const optionalDate = z.union([z.literal(''), date()]).nullable().optional();
const moment = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Choose a date and time');
const pick = (values, message) => z.enum(values, { errorMap: () => ({ message }) });
const blankable = (schema) => z.union([z.literal(''), schema]).nullable().optional();

const lead = z.object({
  property_id: objectId('Choose a property'),
  name: required(120, 'Enter their name'), phone, email,
  source: pick(m.LEAD_SOURCES, 'Choose where the enquiry came from').optional(),
  sharing: blankable(pick(['single', 'double', 'triple', 'dormitory'], 'Choose the sharing type')),
  room_category: optional(60), budget: money, move_in_by: optionalDate,
  assigned_to: blankable(objectId('Choose a team member')),
  follow_up_at: blankable(moment),
});
const stage = z.object({ stage: pick(m.MANUAL_STAGES, 'A lead is marked booked by making a booking'), reason: optional(300) });
const note = z.object({ text: required(1000, 'Write the note') });
const visit = z.object({ scheduled_at: moment, notes: optional(500) });
const visitChange = z.object({
  status: pick(m.VISIT_STATUSES, 'Choose the visit status').optional(),
  scheduled_at: moment.optional(), outcome: optional(500), notes: optional(500),
});
const importEnquiries = z.object({ ids: z.array(objectId()).min(1, 'Choose enquiries to import').max(100) });

const person = z.object({ name: optional(120), relation: optional(60), phone: z.union([z.literal(''), phoneText]).nullable().optional() }).optional();
const tenant = z.object({
  property_id: objectId('Choose a property'),
  name: required(120, 'Enter the tenant’s name'), phone, email,
  gender: blankable(pick(['male', 'female', 'other'], 'Choose a gender')),
  date_of_birth: optionalDate.refine((v) => !v || (v < new Date().toISOString().slice(0, 10) && v > '1900-01-01'), 'Check the date of birth'),
  occupation: optional(120), institution: optional(160), permanent_address: optional(600),
  guardian: person, emergency: person,
});
const kyc = z.object({ status: pick(['pending', 'verified', 'rejected'], 'Choose the verification result'), note: optional(300) });

const agreement = z.object({ reference: optional(80), start_date: optionalDate, end_date: optionalDate })
  .refine((a) => !a.start_date || !a.end_date || a.end_date >= a.start_date, { message: 'The agreement ends before it starts', path: ['end_date'] });
const toAgreement = (a) => a && { reference: a.reference || undefined, startDate: a.start_date || undefined, endDate: a.end_date || undefined };

const terms = { rent: money, deposit: money };
const booking = z.object({
  tenant_id: objectId('Choose the tenant'), bed_id: objectId('Choose a bed'), move_in_date: date('Choose the move-in date'),
  token_amount: money, token_note: optional(200), lead_id: objectId().optional(), ...terms,
});
const reason = z.object({ reason: required(300, 'Give a reason') });
const arrival = z.object({ date: optionalDate, agreement: agreement.optional() });
const moveIn = arrival.extend({ bed_id: objectId('Choose a bed'), ...terms });
const notice = z.object({ expected_move_out: date('Choose the expected move-out date') });
const departure = z.object({ date: optionalDate, note: optional(500) });
const transfer = departure.extend({ bed_id: objectId('Choose the new bed'), ...terms });

const id = (v) => (v ? String(v._id || v) : null);
const ymd = (v) => (v ? v.toISOString().slice(0, 10) : null);
const none = (v) => (v === undefined || v === '' ? null : v);

const shapeLead = (l) => ({
  id: id(l._id), property_id: id(l.property), property_name: l.property?.name || null,
  name: l.name, phone: l.phone, email: l.email || '', source: l.source, sharing: l.sharing || '', room_category: l.roomCategory || '',
  budget: none(l.budget), move_in_by: ymd(l.moveInBy), stage: l.stage,
  assigned_to: id(l.assignedTo), assigned_name: l.assignedTo?.name || null,
  follow_up_at: l.followUpAt || null, overdue: !!l.followUpAt && l.followUpAt < new Date() && !['lost', 'booked'].includes(l.stage),
  lost_reason: l.lostReason || '', tenant_id: id(l.tenant), imported: !!l.sourceLead, created_at: l.createdAt,
});

const shapeVisit = (v) => ({
  id: id(v._id), lead_id: id(v.lead), lead_name: v.lead?.name || null, property_id: id(v.property), property_name: v.property?.name || null,
  scheduled_at: v.scheduledAt, status: v.status, notes: v.notes || '', outcome: v.outcome || '',
});

/** What a tenant list or any `tenant.view` role sees. */
const shapeTenant = (t) => ({
  id: id(t._id), name: t.name, phone: t.phone, email: t.email || '', status: t.status, kyc_status: t.kyc?.status || 'pending',
  property_ids: (t.properties || []).map(id),
  emergency: { name: t.emergency?.name || '', relation: t.emergency?.relation || '', phone: t.emergency?.phone || '' },
});

/** The personal details, for those who manage tenants. */
const shapeProfile = (t) => ({
  gender: t.gender || '', date_of_birth: ymd(t.dateOfBirth), occupation: t.occupation || '', institution: t.institution || '',
  permanent_address: openText(t.permanentAddress) || '',
  guardian: { name: t.guardian?.name || '', relation: t.guardian?.relation || '', phone: t.guardian?.phone || '' },
  kyc_note: t.kyc?.note || '',
});

const money_ = (doc, show, fields) => (show ? Object.fromEntries(fields.map(([k, path]) => [k, none(doc[path])])) : {});

const shapeBooking = (b, show) => ({
  id: id(b._id), tenant_id: id(b.tenant), tenant_name: b.tenant?.name || null, property_id: id(b.property), property_name: b.property?.name || null,
  bed_id: id(b.bed), room_number: b.room?.number || null, bed_number: b.bed?.number || null, move_in_date: ymd(b.moveInDate),
  status: b.status, cancel_reason: b.cancelReason || '', due: b.status === 'confirmed' && b.moveInDate <= today(),
  ...money_(b, show, [['rent', 'rent'], ['deposit', 'deposit'], ['token_amount', 'tokenAmount'], ['token_note', 'tokenNote']]),
});

const shapeStay = (s, show) => ({
  id: id(s._id), tenant_id: id(s.tenant), tenant_name: s.tenant?.name || null, property_id: id(s.property), bed_id: id(s.bed), label: s.label,
  status: s.status, start_date: ymd(s.startDate), end_date: ymd(s.endDate), end_reason: s.endReason || null, end_note: s.endNote || '',
  notice_given_on: ymd(s.noticeGivenOn), expected_move_out: ymd(s.expectedMoveOut),
  agreement: { reference: s.agreement?.reference || '', start_date: ymd(s.agreement?.startDate), end_date: ymd(s.agreement?.endDate) },
  ...money_(s, show, [['rent', 'rent'], ['deposit', 'deposit']]),
});

module.exports = {
  lead, stage, note, visit, visitChange, importEnquiries, tenant, kyc, agreement, toAgreement, booking, reason, arrival, moveIn, notice, departure, transfer,
  shapeLead, shapeVisit, shapeTenant, shapeProfile, shapeBooking, shapeStay, ymd,
};
