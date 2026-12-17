// RNI's internal telecalling team. Admin manages the employees; a telecaller
// reaches only their own record. See docs/TELECALLING_PHASE1_AUDIT.md.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const TelecallingEmployee = require('../models/TelecallingEmployee');
const Lead = require('../models/Lead');
const { requireAuth, requireRole, passwordChangeMoment } = require('../middleware/auth');
const { writeAudit, recordRefusal } = require('../services/audit');
const assignment = require('../services/telecalling/assignment');
const { StatusLog } = require('../models/TelecallingWork');
const { generateTemporaryPassword, temporaryPasswordExpiry } = require('../utils/passwords');
const { asyncHandler, paginate, HttpError, escapeRegex, objectId } = require('../utils/helpers');

const { EMPLOYMENT_STATUSES, SIGN_IN_STATUSES } = TelecallingEmployee;

router.use(requireAuth, (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.once('finish', () => { if (res.statusCode === 403) recordRefusal(req, 'not permitted'); });
  next();
});

const phone = z.string().regex(/^[0-9]{10}$/, 'Enter a valid 10 digit mobile number');
const idParam = objectId('Invalid employee');

function shape(employee, user) {
  return {
    id: String(employee._id),
    user_id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone,
    employment_status: employee.employmentStatus,
    activity_status: employee.activityStatus,
    activity_changed_at: employee.activityChangedAt || null,
    superfone_phone: employee.superfonePhone || null,
    superfone_user_id: employee.superfoneUserId || null,
    status_reason: employee.statusReason || null,
    terminated_at: employee.terminatedAt || null,
    working_days: employee.workingDays,
    work_start: employee.workStart,
    work_end: employee.workEnd,
    capacity: employee.capacity,
    last_login_at: user.lastLoginAt || null,
    created_at: employee.createdAt,
  };
}

/* =============================================================== telecaller */

/** The signed-in telecaller's own record. Employment is checked here too, so
 *  re-enabling the user account somewhere else does not restore access. */
const asTelecaller = [requireRole('telecaller'), asyncHandler(async (req, _res, next) => {
  const employee = await TelecallingEmployee.findOne({ user: req.user._id });
  if (!employee || !SIGN_IN_STATUSES.includes(employee.employmentStatus)) {
    throw new HttpError(403, 'Your telecalling access is not active');
  }
  req.employee = employee;
  next();
})];

router.get('/me', asTelecaller, (req, res) => res.json({ data: shape(req.employee, req.user) }));

router.put('/me/activity', asTelecaller, asyncHandler(async (req, res) => {
  // `on-call` is set by the system from a call, never chosen by hand
  const { activity_status } = z.object({ activity_status: z.enum(['available', 'busy', 'on-break', 'offline']) }).parse(req.body);
  req.employee.activityStatus = activity_status;
  req.employee.activityChangedAt = new Date();
  await req.employee.save();
  await StatusLog.create({ employee: req.employee._id, status: activity_status });
  res.json({ data: shape(req.employee, req.user) });
}));

// a telecaller's own leads, follow-ups and calls
router.use(['/me/dashboard', '/me/leads', '/me/followups', '/me/calls', '/me/performance'], asTelecaller);
router.use(require('./telecalling-work.routes'));

/* ==================================================================== admin */

router.use(['/employees', '/leads', '/assignments', '/settings', '/listings', '/calls', '/call-events', '/overview', '/performance', '/export'], requireRole('admin'));
router.use(require('./telecalling-queue.routes'));
router.use(require('./telecalling-performance.routes'));

const clockTime = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Use a time like 09:00');

async function load(id) {
  const employee = await TelecallingEmployee.findById(idParam.parse(id));
  const user = employee && await User.findOne({ _id: employee.user, role: 'telecaller' });
  if (!user) throw new HttpError(404, 'Employee not found');
  return { employee, user };
}

/** One person per login email / mobile number, and per Superfone number. */
async function assertUnique({ email, phone: mobile, superfonePhone }, self = {}) {
  const clauses = [...(email ? [{ email: email.toLowerCase() }] : []), ...(mobile ? [{ phone: mobile }] : [])];
  if (clauses.length && await User.exists({ _id: { $ne: self.userId || null }, $or: clauses })) {
    throw new HttpError(409, 'An account already exists with this email or mobile number');
  }
  if (superfonePhone && await TelecallingEmployee.exists({
    _id: { $ne: self.employeeId || null }, superfonePhone, employmentStatus: { $ne: 'terminated' },
  })) {
    throw new HttpError(409, 'Another telecaller already has this Superfone number');
  }
}

const newTemporaryPassword = () => ({ temporaryPassword: generateTemporaryPassword(), expiresAt: temporaryPasswordExpiry() });

/** Sets a one-time password and signs the account out everywhere. */
function applyTemporaryPassword(user, temporary) {
  user.password = temporary.temporaryPassword;
  user.mustChangePassword = true;
  user.tempPasswordExpiresAt = temporary.expiresAt;
  user.passwordChangedAt = passwordChangeMoment();
}

router.get('/employees', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = {};
  if (req.query.status) {
    if (!EMPLOYMENT_STATUSES.includes(req.query.status)) throw new HttpError(400, 'Invalid status filter');
    filter.employmentStatus = req.query.status;
  }
  if (req.query.q) {
    const q = new RegExp(escapeRegex(String(req.query.q).trim()), 'i');
    filter.user = { $in: await User.find({ role: 'telecaller', $or: [{ name: q }, { email: q }, { phone: q }] }).distinct('_id') };
  }
  const [rows, total] = await Promise.all([
    TelecallingEmployee.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit).populate('user'),
    TelecallingEmployee.countDocuments(filter),
  ]);
  const held = await Lead.aggregate([
    { $match: { 'telecalling.assignee': { $in: rows.map((r) => r._id) }, 'telecalling.status': { $nin: assignment.FINISHED } } },
    { $group: { _id: '$telecalling.assignee', n: { $sum: 1 } } },
  ]);
  const open = new Map(held.map((h) => [String(h._id), h.n]));
  res.json({
    data: rows.filter((r) => r.user).map((r) => ({ ...shape(r, r.user), open_leads: open.get(String(r._id)) || 0 })),
    meta: { page, limit, total, waiting_for_handover: await assignment.waitingForHandover() },
  });
}));

router.post('/employees', asyncHandler(async (req, res) => {
  const d = z.object({
    name: z.string().trim().min(2, 'Enter a name').max(120),
    email: z.string().trim().email('Enter a valid email'),
    phone,
    superfone_phone: phone.optional().or(z.literal('')),
    superfone_user_id: z.string().trim().max(60).optional(),
  }).parse(req.body);
  await assertUnique({ email: d.email, phone: d.phone, superfonePhone: d.superfone_phone });

  // shown to the administrator once, here; only its hash is kept
  const temporary = newTemporaryPassword();
  const user = await User.create({
    name: d.name,
    email: d.email,
    phone: d.phone,
    role: 'telecaller',
    password: temporary.temporaryPassword,
    mustChangePassword: true,
    tempPasswordExpiresAt: temporary.expiresAt,
  });
  let employee;
  try {
    employee = await TelecallingEmployee.create({
      user: user._id,
      superfonePhone: d.superfone_phone || undefined,
      superfoneUserId: d.superfone_user_id || undefined,
    });
  } catch (e) {
    await User.deleteOne({ _id: user._id }); // never leave a login with no employee record
    throw e;
  }
  await writeAudit(req, { targetUser: user._id, action: 'telecaller_create', newStatus: 'invited' });
  res.status(201).json({ data: shape(employee, user), meta: temporary });
}));

router.get('/employees/:id', asyncHandler(async (req, res) => {
  const { employee, user } = await load(req.params.id);
  res.json({ data: shape(employee, user) });
}));

router.put('/employees/:id', asyncHandler(async (req, res) => {
  const d = z.object({
    name: z.string().trim().min(2, 'Enter a name').max(120).optional(),
    phone: phone.optional(),
    superfone_phone: phone.optional().or(z.literal('')),
    superfone_user_id: z.string().trim().max(60).optional(),
    working_days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    work_start: clockTime.optional(),
    work_end: clockTime.optional(),
    capacity: z.number().int().min(0).max(1000).optional(),
  }).parse(req.body);
  const { employee, user } = await load(req.params.id);
  if ((d.work_start ?? employee.workStart) >= (d.work_end ?? employee.workEnd)) throw new HttpError(422, 'Work must end after it starts');
  await assertUnique({ phone: d.phone, superfonePhone: d.superfone_phone }, { userId: user._id, employeeId: employee._id });

  if (d.name !== undefined) user.name = d.name;
  if (d.phone !== undefined) user.phone = d.phone;
  if (d.superfone_phone !== undefined) employee.superfonePhone = d.superfone_phone || undefined;
  if (d.superfone_user_id !== undefined) employee.superfoneUserId = d.superfone_user_id || undefined;
  if (d.working_days !== undefined) employee.workingDays = [...new Set(d.working_days)].sort();
  if (d.work_start !== undefined) employee.workStart = d.work_start;
  if (d.work_end !== undefined) employee.workEnd = d.work_end;
  if (d.capacity !== undefined) employee.capacity = d.capacity;
  await user.save();
  await employee.save();
  const changed = Object.keys(d);
  if (changed.length) await writeAudit(req, { targetUser: user._id, action: 'telecaller_update', reason: changed.join(', ') });
  res.json({ data: shape(employee, user) });
}));

router.post('/employees/:id/reset-password', asyncHandler(async (req, res) => {
  const { employee, user } = await load(req.params.id);
  if (!SIGN_IN_STATUSES.includes(employee.employmentStatus)) throw new HttpError(409, 'Activate this employee first');
  const temporary = newTemporaryPassword();
  applyTemporaryPassword(user, temporary);
  await user.save();
  await writeAudit(req, { targetUser: user._id, action: 'telecaller_password_reset' });
  res.json({ data: shape(employee, user), meta: temporary });
}));

/* Employment changes. Nothing here deletes anything: history stays, and a
 * terminated employee can be brought back with a new temporary password. */
const CHANGES = {
  activate: { to: 'active', from: ['inactive', 'suspended', 'terminated'] },
  deactivate: { to: 'inactive', from: ['invited', 'active', 'suspended'] },
  suspend: { to: 'suspended', from: ['invited', 'active', 'inactive'] },
  terminate: { to: 'terminated', from: ['invited', 'active', 'inactive', 'suspended'] },
};

for (const [verb, { to, from }] of Object.entries(CHANGES)) {
  router.post(`/employees/:id/${verb}`, asyncHandler(async (req, res) => {
    const { reason = '' } = z.object({ reason: z.string().trim().max(500).optional() }).parse(req.body || {});
    if (verb !== 'activate' && reason.length < 3) throw new HttpError(422, 'Give a reason');
    const { employee, user } = await load(req.params.id);
    const previous = employee.employmentStatus;
    if (!from.includes(previous)) throw new HttpError(409, `This employee is ${previous}; they cannot be ${verb}d`);

    let temporary = null;
    if (verb === 'activate') {
      await assertUnique({ superfonePhone: employee.superfonePhone }, { employeeId: employee._id });
      user.status = 'active';
      // someone who left, or never replaced their first password, gets a new one
      if (previous === 'terminated' || user.mustChangePassword) {
        temporary = newTemporaryPassword();
        applyTemporaryPassword(user, temporary);
      }
      employee.employmentStatus = user.mustChangePassword ? 'invited' : 'active';
      employee.terminatedAt = undefined;
    } else {
      user.status = 'suspended'; // refused on their very next request
      employee.employmentStatus = to;
      employee.activityStatus = 'offline';
      employee.activityChangedAt = new Date();
      await StatusLog.create({ employee: employee._id, status: 'offline' });
      if (verb === 'terminate') {
        employee.terminatedAt = new Date();
        user.passwordChangedAt = passwordChangeMoment(); // old sessions stay dead even if reactivated
      }
    }
    employee.statusReason = reason || undefined;
    await user.save();
    await employee.save();
    await writeAudit(req, {
      targetUser: user._id, action: `telecaller_${verb}`, previousStatus: previous, newStatus: employee.employmentStatus, reason,
    });
    // someone who is gone must not sit on customers; a suspension keeps their leads
    // Whatever fails from here on is finished by assignment.recover()
    let released = 0;
    let handover;
    if (verb === 'terminate' || verb === 'deactivate') {
      released = await assignment.releaseAll(employee, { by: req.user._id, reason });
      if (verb === 'terminate') {
        const { assigned } = await assignment.handOverWaiting({ by: req.user._id });
        handover = { assigned, waiting: await assignment.waitingForHandover() };
        if (released) {
          await writeAudit(req, {
            targetUser: user._id, action: 'telecaller_handover',
            reason: `${released} lead(s) released, ${handover.assigned} handed on, ${handover.waiting} waiting`,
          });
        }
      }
      if (released) await assignment.autoAssignIfEnabled();
    }
    res.json({ data: shape(employee, user), released, handover, meta: temporary || undefined });
  }));
}

module.exports = router;
