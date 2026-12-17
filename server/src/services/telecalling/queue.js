// Which enquiries reach RNI's telecallers (docs/TELECALLING_PHASE1_AUDIT.md,
// decisions D1, D4, D5). A lead is queued when the customer agreed to be
// contacted and it is either a general contact enquiry or about a listing RNI
// manages. Rental CRM leads are a different collection and never come here.
const Lead = require('../../models/Lead');
const Property = require('../../models/Property');
const Project = require('../../models/Project');
const { autoAssignIfEnabled } = require('./assignment');

const CHANNELS = ['website', 'microsite', 'chatbot', 'admin'];
const LISTER_CLOSED = ['booked', 'closed', 'lost'];

async function rniHandles(lead) {
  if (lead.property) return !!(await Property.exists({ _id: lead.property, rniManaged: true }));
  if (lead.project) return !!(await Project.exists({ _id: lead.project, rniManaged: true }));
  // services and bank auctions have no switch; `contact` with neither is general
  return lead.source === 'contact' && !lead.service && !lead.bankAuction;
}

/** Puts the lead in the queue if it belongs there. Safe to call repeatedly. */
async function queueIfEligible(leadId, channel = 'website') {
  const lead = await Lead.findById(leadId).select('+telecalling').lean();
  if (!lead || lead.telecalling || !lead.consentAt || LISTER_CLOSED.includes(lead.status)) return false;
  if (!(await rniHandles(lead))) return false;
  // conditional write: two identical submissions queue it once
  const r = await Lead.updateOne(
    { _id: lead._id, 'telecalling.status': { $exists: false } },
    { $set: { telecalling: { status: 'new', channel: CHANNELS.includes(channel) ? channel : 'website', queuedAt: new Date() } } }
  );
  if (!r.modifiedCount) return false;
  await autoAssignIfEnabled();
  return true;
}

module.exports = { queueIfEligible };
