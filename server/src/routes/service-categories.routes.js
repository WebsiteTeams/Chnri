// The categories the public browses the two service divisions by.
const router = require('express').Router();
const { z } = require('zod');
const ServiceCategory = require('../models/ServiceCategory');
const ProfessionalProfile = require('../models/ProfessionalProfile');
const { optionalAuth, requireAuth } = require('../middleware/auth');
const { assertPortalAccess } = require('../services/staffScope');
const { writeAudit } = require('../services/audit');
const { ensureDefaults } = require('../services/servicesPlatform/categories');
const { DIVISIONS } = require('../services/servicesPlatform/divisions');
const { asyncHandler, HttpError } = require('../utils/helpers');

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const shape = (c) => ({ id: String(c._id), division: c.division, key: c.key, label: c.label, description: c.description || null, icon: c.icon || null, order: c.order, active: c.active });

/** Admin, or an employee in charge of service providers. */
async function staffOnly(req) {
  if (!['admin', 'employee'].includes(req.user.role)) throw new HttpError(403, 'Not allowed');
  await assertPortalAccess(req.user, 'service');
}

router.get('/', optionalAuth, asyncHandler(async (req, res) => {
  await ensureDefaults();
  const filter = {};
  if (DIVISIONS.includes(req.query.division)) filter.division = req.query.division;
  // inactive categories are for the staff who manage them
  const staff = req.user && ['admin', 'employee'].includes(req.user.role);
  if (!(staff && ['1', 'true'].includes(req.query.include_inactive))) filter.active = true;
  const rows = await ServiceCategory.find(filter).sort({ division: 1, order: 1, label: 1 }).lean();
  res.json({ data: rows.map(shape) });
}));

const body = z.object({
  division: z.enum(['professional', 'home']),
  key: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,60}$/, 'Use letters, numbers and underscores for the key'),
  label: z.string().trim().min(2, 'Enter a name').max(80),
  description: z.string().trim().max(300).optional(),
  icon: z.string().trim().max(40).optional(),
  order: z.coerce.number().int().min(0).max(100000).optional(),
  active: z.boolean().optional(),
});

router.post('/', requireAuth, asyncHandler(async (req, res) => {
  await staffOnly(req);
  await ensureDefaults();
  const d = body.parse(req.body);
  try {
    const created = await ServiceCategory.create(d);
    await writeAudit(req, { action: 'service_category_create', newStatus: `${d.division}:${d.key}` });
    res.status(201).json({ data: shape(created) });
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'That category already exists in this division');
    throw e;
  }
}));

router.put('/:id', requireAuth, asyncHandler(async (req, res) => {
  await staffOnly(req);
  const d = body.omit({ division: true, key: true }).partial().parse(req.body); // a key is what portfolios refer to, so it stays
  const found = isId(req.params.id) ? await ServiceCategory.findByIdAndUpdate(req.params.id, d, { new: true, runValidators: true }) : null;
  if (!found) throw new HttpError(404, 'Category not found');
  await writeAudit(req, { action: 'service_category_update', newStatus: `${found.division}:${found.key}` });
  res.json({ data: shape(found) });
}));

router.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  await staffOnly(req);
  const found = isId(req.params.id) ? await ServiceCategory.findById(req.params.id) : null;
  if (!found) throw new HttpError(404, 'Category not found');
  if (found.division === 'professional' && await ProfessionalProfile.exists({ categoryKeys: found.key })) {
    throw new HttpError(409, 'Portfolios use this category. Switch it off instead of deleting it.');
  }
  await found.deleteOne();
  await writeAudit(req, { action: 'service_category_delete', newStatus: `${found.division}:${found.key}` });
  res.json({ message: 'Category removed' });
}));

module.exports = router;
