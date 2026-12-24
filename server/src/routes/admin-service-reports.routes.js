// Numbers for the Services section of the admin dashboard.
const router = require('express').Router();
const reports = require('../services/servicesPlatform/reports');
const { managedUserIds, assertPortalAccess } = require('../services/staffScope');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/helpers');

router.use(requireAuth, asyncHandler(async (req, _res, next) => {
  if (!['admin', 'employee'].includes(req.user.role)) throw new HttpError(403, 'Not allowed');
  await assertPortalAccess(req.user, 'service');
  next();
}));

router.get('/summary', asyncHandler(async (req, res) => {
  res.json({ data: await reports.summary(await managedUserIds(req.user, 'service')) });
}));

const day = (v, fallback) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? new Date(`${v}T00:00:00+05:30`) : fallback);

router.get('/revenue', asyncHandler(async (req, res) => {
  const to = day(req.query.to, new Date());
  const toExclusive = day(req.query.to, null) ? new Date(to.getTime() + 86400000) : to;
  const from = day(req.query.from, new Date(toExclusive.getTime() - 30 * 86400000));
  if (from >= toExclusive || toExclusive - from > 366 * 86400000) throw new HttpError(422, 'Choose a range of up to a year');
  res.json({ data: await reports.revenueByDay(await managedUserIds(req.user, 'service'), from, toExclusive) });
}));

module.exports = router;
