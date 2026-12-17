// Performance figures and exports. Mounted by telecalling.routes.js, which has
// already limited the admin paths to administrators and `/me/performance` to the
// signed-in telecaller.
const router = require('express').Router();
const TelecallingEmployee = require('../models/TelecallingEmployee');
const AuditLog = require('../models/AuditLog');
const { FollowUp } = require('../models/TelecallingWork');
const metrics = require('../services/telecalling/metrics');
const reports = require('../services/telecalling/reports');
const { shapeFollowUp } = require('../services/telecalling/shape');
const { writeAudit } = require('../services/audit');
const { asyncHandler, paginate, HttpError, objectId } = require('../utils/helpers');

const id = objectId('Invalid id');
const withUser = { path: 'user', select: 'name email phone lastLoginAt' };

async function load(value) {
  const employee = await TelecallingEmployee.findById(id.parse(value)).populate(withUser).lean();
  if (!employee?.user) throw new HttpError(404, 'Employee not found');
  return employee;
}

async function performanceOf(employee, p) {
  const [figures] = await metrics.forEmployees([employee], p);
  return { period: { from: p.from, to: p.to }, ...figures };
}

router.get('/me/performance', asyncHandler(async (req, res) => {
  const employee = { ...req.employee.toObject(), user: req.user };
  res.json({ data: await performanceOf(employee, metrics.period(req.query)) });
}));

router.get('/overview', asyncHandler(async (req, res) => {
  res.json({ data: await metrics.overview(metrics.period(req.query)) });
}));

const SORTS = {
  name: (r) => r.name.toLowerCase(),
  assigned: (r) => r.assigned,
  contacted: (r) => r.contacted,
  contact_rate: (r) => r.contact_rate,
  interested: (r) => r.interested,
  converted: (r) => r.converted,
  conversion_rate: (r) => r.conversion_rate,
  calls: (r) => r.calls.total,
  answered: (r) => r.calls.answered,
  overdue: (r) => r.follow_ups.overdue,
  last_activity: (r) => r.last_activity_at?.getTime() ?? null,
};

/** One row per telecaller. A team is small, so it is sorted after computing. */
router.get('/performance', asyncHandler(async (req, res) => {
  const p = metrics.period(req.query);
  const { page, limit, offset } = paginate(req.query);
  const sort = req.query.sort || 'name';
  if (!Object.hasOwn(SORTS, sort)) throw new HttpError(400, 'Invalid sort');
  const dir = req.query.dir === 'desc' ? -1 : 1;
  const filter = {};
  if (req.query.status) {
    if (!TelecallingEmployee.EMPLOYMENT_STATUSES.includes(req.query.status)) throw new HttpError(400, 'Invalid status filter');
    filter.employmentStatus = req.query.status;
  }
  const q = String(req.query.q || '').trim().toLowerCase();
  const team = (await TelecallingEmployee.find(filter).populate(withUser).lean())
    .filter((e) => e.user && (!q || [e.user.name, e.user.email, e.user.phone].some((v) => v?.toLowerCase().includes(q))));
  const value = SORTS[sort];
  const rows = (await metrics.forEmployees(team, p)).sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === y) return a.name.localeCompare(b.name);
    if (x === null) return 1; // "no figure" goes last either way
    if (y === null) return -1;
    return x < y ? -dir : dir;
  });
  res.json({
    data: rows.slice(offset, offset + limit).map(({ trend, ...row }) => row),
    meta: { page, limit, total: rows.length, period: { from: p.from, to: p.to } },
  });
}));

router.get('/employees/:id/performance', asyncHandler(async (req, res) => {
  const employee = await load(req.params.id);
  const p = metrics.period(req.query);
  const [data, history, account] = await Promise.all([
    performanceOf(employee, p),
    metrics.statusHistory(employee._id, p),
    AuditLog.find({ targetUser: employee.user._id, action: /^telecaller_/ }).sort({ createdAt: -1 }).limit(50)
      .populate('admin', 'name').lean(),
  ]);
  res.json({
    data: {
      ...data,
      email: employee.user.email,
      phone: employee.user.phone,
      joined_at: employee.createdAt,
      status_history: history.map((h) => ({ status: h.status, at: h.createdAt })),
      account_history: account.map((a) => ({
        action: a.action.replace(/^telecaller_/, '').replace(/_/g, ' '), by: a.admin?.name || null, reason: a.reason || null, at: a.createdAt,
      })),
    },
  });
}));

router.get('/employees/:id/leads', asyncHandler(async (req, res) => {
  const employee = await load(req.params.id);
  const { page, limit, offset } = paginate(req.query);
  const { rows, total } = await metrics.employeeLeads(employee, metrics.period(req.query), { offset, limit });
  res.json({ data: rows, meta: { page, limit, total } });
}));

router.get('/leads/:id/followups', asyncHandler(async (req, res) => {
  const rows = await FollowUp.find({ lead: id.parse(req.params.id) }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ data: rows.map(shapeFollowUp) });
}));

/** The files hold customers' details, so every download is audited. */
router.get('/export', asyncHandler(async (req, res) => {
  const file = await reports.build({
    report: String(req.query.report || ''),
    format: String(req.query.format || 'csv'),
    employeeId: req.query.employee_id ? id.parse(req.query.employee_id) : null,
    period: metrics.period(req.query),
  });
  await writeAudit(req, { action: 'telecalling_export', reason: file.filename });
  res.set({ 'Content-Type': file.type, 'Content-Disposition': `attachment; filename="${file.filename}"` });
  res.send(file.body);
}));

module.exports = router;
