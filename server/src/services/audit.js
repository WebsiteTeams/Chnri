const AuditLog = require('../models/AuditLog');
const { nn } = require('../utils/helpers');

const clip = (v, n) => (v === undefined || v === null ? undefined : String(v).slice(0, n));

/** One audit entry: who (`actor`), what, on whom, and when (timestamps). */
function writeAudit(req, { targetUser, action, previousStatus, newStatus, reason, project, changes }) {
  return AuditLog.create({
    admin: req.user._id,
    targetUser,
    action,
    previousStatus: clip(previousStatus, 60),
    newStatus: clip(newStatus, 60),
    reason: clip(nn(reason), 500),
    project,
    changes,
  });
}

/** Records an operation that was refused. Never fails the request it describes. */
async function recordRefusal(req, why) {
  try {
    await writeAudit(req, {
      action: 'access_denied',
      reason: `${req.method} ${req.originalUrl.split('?')[0]} — ${why}`,
    });
  } catch (e) {
    console.error('[audit] could not record a refused request:', e.message);
  }
}

module.exports = { writeAudit, recordRefusal };
