// Who a verified lead may be passed to, and passing it on. The list is worked
// out here and checked again when the choice is made.
const Lead = require('../../models/Lead');
const User = require('../../models/User');
const Property = require('../../models/Property');
const Project = require('../../models/Project');
const ServiceOffering = require('../../models/ServiceOffering');
const Notification = require('../../models/Notification');
const { Activity } = require('../../models/TelecallingWork');
const { canPublish } = require('../serviceProvider');
const followups = require('./followups');
const { LISTER_CLOSED } = require('./intake');
const { HttpError, escapeRegex } = require('../../utils/helpers');

const LABEL = { agent: 'Agent', owner: 'Property Owner', builder: 'Builder', service: 'Service Provider' };

/** By what the customer asked about. A general enquiry could be for anyone. */
function categoriesFor(lead) {
  if (lead.service) return ['service'];
  if (lead.property || lead.project || lead.bankAuction) return ['agent', 'owner', 'builder'];
  return ['agent', 'owner', 'builder', 'service'];
}

const idOf = (ref) => ref?._id || ref;

/** The listing the enquiry is about, with who advertises it. */
async function listingOf(lead) {
  if (lead.property) return Property.findById(idOf(lead.property)).select('user city').lean();
  if (lead.project) {
    const p = await Project.findById(idOf(lead.project)).select('builder city').lean();
    return p && { user: p.builder, city: p.city };
  }
  if (lead.service) return ServiceOffering.findById(idOf(lead.service)).select('user category city').lean();
  return null;
}

/** Users of one category who can take this lead. */
async function filterFor(lead, category) {
  if (!categoriesFor(lead).includes(category)) return null;
  const listing = await listingOf(lead);
  const turnedDown = (lead.rejections || []).map((r) => r.by);
  const and = [
    { role: category, status: 'active', approvalStatus: { $nin: ['pending', 'rejected'] } },
    { _id: { $nin: turnedDown } },
  ];
  // a customer's details go to an owner only for that owner's own property
  if (category === 'owner') and.push({ _id: listing?.user || null });
  // a service enquiry goes to providers offering that kind of service
  if (category === 'service' && listing?.category) {
    and.push({ _id: { $in: await ServiceOffering.find({ category: listing.category, status: 'active' }).distinct('user') } });
  }
  return { filter: { $and: and }, listing };
}

async function eligible(lead, category, q) {
  const found = await filterFor(lead, category);
  if (!found) return [];
  const { filter, listing } = found;
  if (q) filter.$and.push({ $or: ['name', 'city', 'companyName'].map((f) => ({ [f]: new RegExp(escapeRegex(q), 'i') })) });
  const city = String(listing?.city || lead.prefCity || '').toLowerCase();
  const users = await User.find(filter).select('name city companyName role status approvalStatus').sort({ name: 1 }).limit(500).lean();
  // the advertiser first, then people in the same city
  const rank = (u) => (String(u._id) === String(listing?.user) ? 0 : city && u.city?.toLowerCase() === city ? 1 : 2);
  return users.filter(canPublish).sort((a, b) => rank(a) - rank(b)).slice(0, 50).map((u) => ({
    id: String(u._id), name: u.name, company: u.companyName || null, city: u.city || null,
    advertiser: String(u._id) === String(listing?.user),
  }));
}

/**
 * Hands a queued lead to a portal user. `match` limits which leads the write
 * may touch (the telecaller's own, ready to be passed on); it is conditional,
 * so two clicks pass the lead on once.
 */
async function reassign(leadId, { category, userId, note }, actor, match) {
  const lead = await Lead.findById(leadId).select('+telecalling +rejections').lean();
  if (!lead?.telecalling) throw new HttpError(404, 'Lead not found');
  if (LISTER_CLOSED.includes(lead.status)) throw new HttpError(409, `The lister has marked this lead ${lead.status}`);
  const found = await filterFor(lead, category);
  if (!found) throw new HttpError(422, 'That kind of recipient does not fit this enquiry');
  found.filter.$and.push({ _id: userId });
  const user = await User.findOne(found.filter).select('name role status approvalStatus').lean();
  if (!user || !canPublish(user)) throw new HttpError(422, 'This user cannot take this lead');

  const now = new Date();
  const previous = lead.assignedTo || lead.receiver;
  const r = await Lead.updateOne(
    { _id: lead._id, 'telecalling.status': lead.telecalling.status, ...match },
    {
      $set: {
        assignedTo: user._id, assignReason: 'Passed on by RNI after verification', status: 'new', lastFollowupAt: now,
        'telecalling.status': 'reassigned', 'telecalling.reassignedTo': user._id, 'telecalling.reassignedAt': now,
      },
      $unset: { 'telecalling.nextFollowUpAt': 1, 'telecalling.handover': 1 },
      $push: { reassignments: { to: user._id, category, previous, by: actor._id, note: note || undefined, at: now } },
    }
  );
  if (!r.modifiedCount) throw new HttpError(409, 'This lead changed while you were working on it. Refresh and try again.');

  await followups.cancelPending(lead._id);
  await Activity.create({
    lead: lead._id, by: actor._id, type: 'status', from: lead.telecalling.status, to: 'reassigned',
    text: [`Reassigned to ${user.name} (${LABEL[category]})`, note].filter(Boolean).join(': '),
  });
  await Notification.create({
    user: user._id, kind: 'system', title: 'RNI has assigned you a verified lead',
    body: `${lead.name} (${lead.phone}) is waiting for your follow-up.`, link: '/dashboard/leads',
  });
  return { id: String(user._id), name: user.name };
}

module.exports = { LABEL, categoriesFor, eligible, reassign };
