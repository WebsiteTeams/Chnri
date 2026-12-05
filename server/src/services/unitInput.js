// What may be sent about one unit of a building, from the dashboard or from an
// import. The building, its owner and the creator are never taken from input.
const { z } = require('zod');
const { isSafeUrl, UNSAFE_URL_MESSAGE } = require('../utils/safeUrl');
const { UNIT_AVAILABILITY, AREA_UNITS, unitKey } = require('../models/PropertyUnit');

/** Kinds of listing that can hold units. */
const UNIT_PARENT_TYPES = ['apartment'];
const MAX_UNITS_PER_PROPERTY = 500;

const blank = (v) => (v === '' || v === null ? null : v);
const opt = (schema) => z.preprocess(blank, schema.nullable()).optional();
const str = (max) => opt(z.string().trim().max(max));
const number = () => z.coerce.number({ invalid_type_error: 'Enter a number' });
const int = (min, max) => opt(number().int('Enter a whole number').min(min).max(max));
const amount = opt(number().min(0, 'Cannot be negative').max(1e13));
const required = (message, schema) => z.preprocess((v) => (v === '' || v === null ? undefined : v), schema);

const shape = {
  unit_number: z.string({ required_error: 'Enter the unit number' }).trim().min(1, 'Enter the unit number').max(40)
    .refine((v) => unitKey(v), 'Enter a unit number with letters or digits'),
  unit_type: str(60),
  bhk: required('Enter the BHK', z.coerce.number({ required_error: 'Enter the BHK', invalid_type_error: 'Enter the BHK as a number' }).int().min(0).max(20)),
  bathrooms: int(0, 20), balconies: int(0, 20),
  floor_no: int(-5, 200), total_floors: int(0, 200),
  built_up_area: required('Enter the area', z.coerce.number({ required_error: 'Enter the area', invalid_type_error: 'Enter the area as a number' }).min(1, 'The area must be at least 1').max(1e9)),
  area_unit: z.enum(AREA_UNITS).optional(),
  facing: str(30),
  price: amount, rent: amount, advance: amount, maintenance: amount,
  availability: z.enum(UNIT_AVAILABILITY).optional(),
  description: str(2000),
  amenities: z.array(z.string().trim().max(80)).max(60).optional(),
  images: z.array(z.object({
    url: z.string().trim().min(1).max(400).refine(isSafeUrl, UNSAFE_URL_MESSAGE),
    caption: z.string().trim().max(160).optional(),
    category: z.string().trim().max(30).optional(),
  })).max(20, 'A unit can have at most 20 images').optional(),
};

const createUnit = z.object(shape);
const updateUnit = z.object(Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, v.optional()])));

const FIELDS = {
  unit_number: 'unitNumber', unit_type: 'unitType', bhk: 'bhk', bathrooms: 'bathrooms', balconies: 'balconies',
  floor_no: 'floorNo', total_floors: 'totalFloors', built_up_area: 'builtUpArea', area_unit: 'areaUnit',
  facing: 'facing', price: 'price', rent: 'rent', advance: 'advance', maintenance: 'maintenance',
  availability: 'availability', description: 'description', amenities: 'amenities', images: 'images',
};

/** Checked input → model columns; null means "clear it". */
function toUnit(d) {
  const out = {};
  for (const [key, column] of Object.entries(FIELDS)) if (d[key] !== undefined) out[column] = d[key];
  if (out.unitNumber) out.unitKey = unitKey(out.unitNumber);
  return out;
}

/** Rules that involve more than one field, for a unit of a `purpose` listing.
 *  `u` uses model names. Returns [{ field, message }]. */
function unitProblems(u, purpose) {
  const out = [];
  if (purpose === 'sale') {
    if (!(u.price > 0)) out.push({ field: 'price', message: 'Enter the expected price of this unit' });
  } else if (!(u.rent > 0)) out.push({ field: 'rent', message: 'Enter the monthly rent of this unit' });
  if (u.floorNo != null && u.totalFloors != null && u.floorNo > u.totalFloors) {
    out.push({ field: 'floor_no', message: 'The floor number is above the total number of floors' });
  }
  return out;
}

const shapeUnit = (u) => ({
  id: String(u._id), unit_number: u.unitNumber, unit_type: u.unitType || null, bhk: u.bhk,
  bathrooms: u.bathrooms ?? null, balconies: u.balconies ?? null, floor_no: u.floorNo ?? null, total_floors: u.totalFloors ?? null,
  built_up_area: u.builtUpArea, area_unit: u.areaUnit, facing: u.facing || null,
  price: u.price ?? null, rent: u.rent ?? null, advance: u.advance ?? null, maintenance: u.maintenance ?? null,
  availability: u.availability, description: u.description || null, amenities: u.amenities || [],
  images: (u.images || []).map((i) => ({ url: i.url, caption: i.caption || '', category: i.category || 'gallery' })),
  updated_at: u.updatedAt,
});

module.exports = { UNIT_PARENT_TYPES, MAX_UNITS_PER_PROPERTY, createUnit, updateUnit, toUnit, unitProblems, shapeUnit };
