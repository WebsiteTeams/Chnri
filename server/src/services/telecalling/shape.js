// How a queued lead is sent to the admin and to its telecaller.
const { verified } = require('./calls');
require('../../models/BankAuction'); // populated below
require('../../models/ServiceOffering');

const LEAD_POPULATE = [
  { path: 'property', select: 'title locality city' },
  { path: 'project', select: 'name locality city' },
  { path: 'service', select: 'title' },
  { path: 'bankAuction', select: 'property.title' },
  { path: 'receiver', select: 'name role' },
  { path: 'assignedTo', select: 'name role' },
  { path: 'rejections.by', model: 'User', select: 'name role' },
  { path: 'telecalling.reassignedTo', model: 'User', select: 'name role' },
  { path: 'telecalling.assignee', model: 'TelecallingEmployee', select: 'user', populate: { path: 'user', select: 'name' } },
];

function shapeQueuedLead(lead) {
  const t = lead.telecalling;
  const rejections = lead.rejections || [];
  const rejection = rejections[rejections.length - 1];
  // who had it before RNI: whoever turned it down, else whoever it sits with
  const passedOn = lead.reassignments?.[0];
  const original = rejection?.by || (passedOn ? lead.receiver : lead.assignedTo || lead.receiver);
  const person = (u) => (u?.name ? { name: u.name, role: u.role } : null);
  return {
    id: String(lead._id),
    code: `LD-${String(lead._id).slice(-6).toUpperCase()}`,
    trigger: t.trigger || null,
    triggered_at: t.triggeredAt || null,
    received_at: lead.createdAt,
    original_user: person(original),
    rejection_reason: rejection?.reason || null,
    verification: t.verification?.result ? { result: t.verification.result, note: t.verification.note || null, at: t.verification.at } : null,
    reassigned_to: person(t.reassignedTo),
    reassigned_at: t.reassignedAt || null,
    name: lead.name,
    phone: lead.phone,
    email: lead.email || null,
    message: lead.message || null,
    about: lead.property?.title || lead.project?.name || lead.service?.title || lead.bankAuction?.property?.title || null,
    source: lead.source,
    channel: t.channel,
    status: t.status,
    awaiting_handover: Boolean(t.handover && !t.assignee),
    assignee: t.assignee?.user ? { id: String(t.assignee._id), name: t.assignee.user.name } : null,
    queued_at: t.queuedAt,
    assigned_at: t.assignedAt || null,
    last_contacted_at: t.lastContactedAt || null,
    next_follow_up_at: t.nextFollowUpAt || null,
  };
}

/** `lead` may be an id or the populated name and phone. */
const leadRef = (lead) => (lead?.name ? { id: String(lead._id), name: lead.name, phone: lead.phone } : { id: String(lead?._id || lead || '') });

const shapeFollowUp = (f) => ({
  id: String(f._id), lead: leadRef(f.lead), due_at: f.dueAt, note: f.note || null, state: f.state, closed_at: f.closedAt || null,
});
// The recording link itself is never part of this.
const shapeCall = (c) => ({
  id: String(c._id), lead: c.lead ? leadRef(c.lead) : null, disposition: c.disposition || null, note: c.note || null,
  source: c.source, called_at: c.calledAt, direction: c.direction || null, customer_phone: c.customerPhone || null,
  confirmed: Boolean(c.providerKey), answered: c.providerKey && c.providerDisposition ? verified(c) : null,
  duration: c.duration ?? null,
  has_recording: Boolean(c.recordingUrlExpiresAt || (c.requestUuid && c.providerKey && c.duration > 0)),
});
const shapeActivity = (a) => ({ id: String(a._id), type: a.type, text: a.text, by: a.by?.name || null, at: a.createdAt });

module.exports = { shapeQueuedLead, shapeFollowUp, shapeCall, shapeActivity, LEAD_POPULATE };
