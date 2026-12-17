// Follow-up calls: keeping the lead's "next follow-up" in step and reminding
// the telecaller once.
const Lead = require('../../models/Lead');
const Notification = require('../../models/Notification');
const TelecallingEmployee = require('../../models/TelecallingEmployee');
const { FollowUp } = require('../../models/TelecallingWork');

/** Copies the pending follow-up time (or nothing) onto the lead. */
async function syncNext(leadId) {
  const pending = await FollowUp.findOne({ lead: leadId, state: 'scheduled' }).select('dueAt').lean();
  await Lead.updateOne(
    { _id: leadId, 'telecalling.status': { $exists: true } },
    pending ? { 'telecalling.nextFollowUpAt': pending.dueAt } : { $unset: { 'telecalling.nextFollowUpAt': 1 } }
  );
}

/** A pending follow-up goes wherever the lead goes, and its new owner is
 *  reminded even if the previous one already was. */
const handOver = (leadId, employeeId) => FollowUp.updateMany(
  { lead: leadId, state: 'scheduled' },
  employeeId ? { $set: { employee: employeeId }, $unset: { reminderSentAt: 1 } } : { $unset: { employee: 1 } }
);

const cancelPending = (leadId) => FollowUp.updateMany({ lead: leadId, state: 'scheduled' }, { state: 'cancelled', closedAt: new Date() });

/**
 * One in-app notice for each follow-up that has come due. Each is claimed with
 * a conditional write first, so several server instances never remind twice.
 * @returns how many notices were sent
 */
async function sendDueReminders(now = new Date()) {
  const due = await FollowUp.find({ state: 'scheduled', dueAt: { $lte: now }, reminderSentAt: null, employee: { $ne: null } })
    .select('_id').limit(200).lean();
  let sent = 0;
  for (const { _id } of due) {
    const claimed = await FollowUp.findOneAndUpdate({ _id, state: 'scheduled', reminderSentAt: null }, { reminderSentAt: now }).lean();
    if (!claimed) continue;
    const [employee, lead] = await Promise.all([
      TelecallingEmployee.findById(claimed.employee).select('user employmentStatus').lean(),
      Lead.findById(claimed.lead).select('name').lean(),
    ]);
    if (!lead || employee?.employmentStatus !== 'active') continue;
    await Notification.create({
      user: employee.user,
      kind: 'followup',
      title: `Follow-up due: ${lead.name}`,
      body: claimed.note,
      link: `/dashboard/telecalling/leads/${claimed.lead}`,
    });
    sent += 1;
  }
  return sent;
}

module.exports = { syncNext, handOver, cancelPending, sendDueReminders };
