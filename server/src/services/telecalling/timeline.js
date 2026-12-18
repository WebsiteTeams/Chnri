// Everything that has happened to a lead, newest first: the enquiry, the
// lister's notes, rejections, who held it, the telecallers' work and where it
// was passed on. For RNI's own staff only.
const TelecallingAssignment = require('../../models/TelecallingAssignment');
const { Activity } = require('../../models/TelecallingWork');
const User = require('../../models/User');

const TRIGGER_WORDS = { STALE_NO_FOLLOWUP: 'no follow-up', USER_REJECTED: 'rejected by user' };

/** `lead` needs `rejections` and `reassignments` selected. */
async function history(lead) {
  const [assignments, activity, people] = await Promise.all([
    TelecallingAssignment.find({ lead: lead._id }).sort({ createdAt: -1 }).limit(100)
      .populate({ path: 'from to', select: 'user', populate: { path: 'user', select: 'name' } }).lean(),
    Activity.find({ lead: lead._id }).sort({ createdAt: -1 }).limit(200).populate('by', 'name').lean(),
    User.find({
      _id: {
        $in: [
          ...(lead.notes || []).map((n) => n.author?._id || n.author),
          ...(lead.rejections || []).map((r) => r.by?._id || r.by),
        ].filter(Boolean),
      },
    }).select('name').lean(),
  ]);
  const names = new Map(people.map((p) => [String(p._id), p.name]));
  const nameOf = (ref) => (ref ? names.get(String(ref._id || ref)) || null : null);

  const events = [
    { id: `enquiry-${lead._id}`, type: 'enquiry', text: `Enquiry received${lead.message ? `: ${lead.message}` : ''}`, by: lead.name, at: lead.createdAt },
    ...(lead.notes || []).map((n) => ({ id: `note-${n._id}`, type: 'lister-note', text: n.text, by: nameOf(n.author), at: n.createdAt })),
    ...(lead.rejections || []).map((r) => ({ id: `rejection-${r._id}`, type: 'rejection', text: `Rejected (${r.role}): ${r.reason}`, by: nameOf(r.by), at: r.at })),
    ...assignments.map((a) => ({
      id: `assignment-${a._id}`, type: 'assignment', at: a.createdAt, by: null,
      text: [
        a.to ? `Given to ${a.to.user?.name || 'a telecaller'}` : 'Returned to the queue',
        a.method === 'manual' ? 'by hand' : a.method === 'round-robin' ? 'in turn' : null,
        TRIGGER_WORDS[a.trigger] ? `(${TRIGGER_WORDS[a.trigger]})` : null,
        a.reason ? `- ${a.reason}` : null,
      ].filter(Boolean).join(' '),
    })),
    ...activity.map((a) => ({ id: `activity-${a._id}`, type: a.type, text: a.text, by: a.by?.name || null, at: a.createdAt })),
  ];
  return events.sort((a, b) => new Date(b.at) - new Date(a.at));
}

module.exports = { history };
