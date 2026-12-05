// Units of a building listing. The lister and an admin manage them; the
// employee in charge of the lister may look. Anyone else is told the listing
// does not exist, and no unit has a public route.
const router = require('express').Router();
const { z } = require('zod');
const Property = require('../models/Property');
const PropertyUnit = require('../models/PropertyUnit');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/helpers');
const { managesUserId } = require('../services/staffScope');
const { writeAudit } = require('../services/audit');
const { historyPush } = require('../services/propertyLifecycle');
const input = require('../services/unitInput');

const { UNIT_AVAILABILITY } = PropertyUnit;

const load = asyncHandler(async (req, _res, next) => {
  const property = await Property.findById(req.params.id).select('user title slug status purpose propertyType areaUnit').lean();
  const own = property && String(property.user) === String(req.user._id);
  if (!property || !(own || await managesUserId(req.user, property.user))) throw new HttpError(404, 'Property not found');
  req.property = property;
  req.canEdit = own || req.user.role === 'admin';
  next();
});

const guard = [requireAuth, load];

const editable = (req) => {
  if (!req.canEdit) throw new HttpError(403, 'Only the lister or an admin can change units');
};

const duplicate = (e, number) => (e.code === 11000 ? new HttpError(409, `Unit ${number} already exists in this building`) : e);

async function record(req, note) {
  await Property.updateOne({ _id: req.property._id }, { $push: historyPush(req.user, 'units_changed', { note }) });
  if (String(req.property.user) !== String(req.user._id)) {
    await writeAudit(req, { targetUser: req.property.user, action: 'property_units_changed', reason: `"${req.property.title}" — ${note}` });
  }
}

const check = (unit, purpose) => {
  const problem = input.unitProblems(unit, purpose)[0];
  if (problem) throw new HttpError(422, problem.message);
};

function summarise(all) {
  const out = { total: all.length, ...Object.fromEntries(UNIT_AVAILABILITY.map((a) => [a, 0])) };
  for (const u of all) out[u.availability] += 1;
  return out;
}

const filters = z.object({
  bhk: z.coerce.number().optional(), floor: z.coerce.number().optional(), availability: z.enum(UNIT_AVAILABILITY).optional(),
  min_price: z.coerce.number().optional(), max_price: z.coerce.number().optional(),
  min_area: z.coerce.number().optional(), max_area: z.coerce.number().optional(),
});

router.get('/:id/units', guard, asyncHandler(async (req, res) => {
  const f = filters.parse(Object.fromEntries(Object.entries(req.query).filter(([, v]) => v !== '')));
  const all = await PropertyUnit.find({ property: req.property._id }).sort({ floorNo: 1, unitKey: 1 }).lean();
  const amount = (u) => (req.property.purpose === 'sale' ? u.price : u.rent);
  const within = (v, min, max) => (min === undefined || v >= min) && (max === undefined || v <= max);
  const rows = all.filter((u) => (f.bhk === undefined || u.bhk === f.bhk)
    && (f.floor === undefined || u.floorNo === f.floor)
    && (!f.availability || u.availability === f.availability)
    && within(amount(u), f.min_price, f.max_price)
    && within(u.builtUpArea, f.min_area, f.max_area));
  res.set('Cache-Control', 'no-store');
  res.json({
    data: rows.map(input.shapeUnit),
    summary: summarise(all),
    can_edit: req.canEdit,
    supported: input.UNIT_PARENT_TYPES.includes(req.property.propertyType),
    property: {
      id: String(req.property._id), title: req.property.title, slug: req.property.slug, status: req.property.status,
      purpose: req.property.purpose, property_type: req.property.propertyType, area_unit: req.property.areaUnit,
    },
  });
}));

router.post('/:id/units', guard, asyncHandler(async (req, res) => {
  editable(req);
  if (!input.UNIT_PARENT_TYPES.includes(req.property.propertyType)) throw new HttpError(409, 'Units can only be added to an apartment listing');
  const data = input.toUnit(input.createUnit.parse(req.body));
  data.areaUnit ||= req.property.areaUnit;
  check(data, req.property.purpose);
  if ((await PropertyUnit.countDocuments({ property: req.property._id })) >= input.MAX_UNITS_PER_PROPERTY) {
    throw new HttpError(409, `A building holds at most ${input.MAX_UNITS_PER_PROPERTY} units`);
  }
  await PropertyUnit.init(); // the unique unit number rule
  let unit;
  try {
    unit = await PropertyUnit.create({ ...data, property: req.property._id, createdBy: req.user._id });
  } catch (e) { throw duplicate(e, data.unitNumber); }
  await record(req, `unit ${unit.unitNumber} added`);
  res.status(201).json({ data: input.shapeUnit(unit.toObject()) });
}));

router.post('/:id/units/bulk', guard, asyncHandler(async (req, res) => {
  editable(req);
  const d = z.object({
    ids: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).min(1, 'Choose at least one unit').max(input.MAX_UNITS_PER_PROPERTY),
    availability: z.enum(UNIT_AVAILABILITY).optional(),
    price: z.coerce.number().positive('The price must be above zero').max(1e13).optional(),
    rent: z.coerce.number().positive('The rent must be above zero').max(1e13).optional(),
  }).refine((v) => v.availability || v.price || v.rent, 'Choose what to change').parse(req.body);
  const { ids, ...set } = d;
  const filter = { _id: { $in: ids }, property: req.property._id };
  // an id from another building changes nothing at all
  if ((await PropertyUnit.countDocuments(filter)) !== new Set(ids).size) throw new HttpError(404, 'One of those units is not part of this listing');
  const done = await PropertyUnit.updateMany(filter, { $set: set }, { runValidators: true });
  await record(req, `${ids.length} units: ${Object.keys(set).join(', ')} updated`);
  res.json({ updated: done.matchedCount });
}));

async function unitOf(req) {
  const unit = await PropertyUnit.findOne({ _id: req.params.unitId, property: req.property._id }).lean();
  if (!unit) throw new HttpError(404, 'Unit not found');
  return unit;
}

router.put('/:id/units/:unitId', guard, asyncHandler(async (req, res) => {
  editable(req);
  const unit = await unitOf(req);
  const changes = input.toUnit(input.updateUnit.parse(req.body));
  check({ ...unit, ...changes }, req.property.purpose);
  const set = {};
  const unset = {};
  for (const [k, v] of Object.entries(changes)) if (v === null) unset[k] = 1; else set[k] = v;
  let saved;
  try {
    saved = await PropertyUnit.findOneAndUpdate(
      { _id: unit._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { new: true, runValidators: true }
    ).lean();
  } catch (e) { throw duplicate(e, set.unitNumber); }
  if (!saved) throw new HttpError(404, 'Unit not found');
  await record(req, `unit ${saved.unitNumber} edited`);
  res.json({ data: input.shapeUnit(saved) });
}));

router.delete('/:id/units/:unitId', guard, asyncHandler(async (req, res) => {
  editable(req);
  const unit = await unitOf(req);
  await PropertyUnit.deleteOne({ _id: unit._id });
  await record(req, `unit ${unit.unitNumber} deleted`);
  res.json({ message: 'Unit deleted' });
}));

module.exports = router;
