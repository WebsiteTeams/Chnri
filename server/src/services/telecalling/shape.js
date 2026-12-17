// How a queued lead is sent to the admin and to its telecaller.
const { verified } = require('./calls');

const LEAD_POPULATE = [
  { path: 'property', select: 'title locality city' },
  { path: 'project', select: 'name locality city' },
  { path: 'telecalling.assignee', model: 'TelecallingEmployee', select: 'user', populate: { path: 'user', select: 'name' } },
];

function shapeQueuedLead(lead) {
  const t = lead.telecalling;
  const listing = lead.property || lead.project;
  return {
    id: String(lead._id),
    name: lead.name,
    phone: lead.phone,
    email: lead.email || null,
    message: lead.message || null,
    about: listing?.title || listing?.name || null,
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
