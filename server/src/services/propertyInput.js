// What a lister may send about a property. Verification, publishing, featured
// and reviewer fields are not here, so a request body cannot set them.
const { z } = require('zod');
const { isSafeUrl, UNSAFE_URL_MESSAGE } = require('../utils/safeUrl');
const { sealText } = require('../utils/fileCrypto');
const { AVAILABILITY } = require('./propertyLifecycle');

const PROPERTY_TYPES = ['apartment', 'villa', 'independent-house', 'plot', 'office', 'shop', 'warehouse', 'farmhouse'];
const PURPOSES = ['sale', 'rent', 'pg', 'lease'];
const IMAGE_CATEGORIES = ['gallery', 'interior', 'exterior', 'drone', 'panorama', 'floor-plan', 'layout-plan'];
const MAX_IMAGES = 30;

const blank = (v) => (v === '' || v === null ? null : v);
/** Optional field that can also be cleared by sending '' or null. */
const opt = (schema) => z.preprocess(blank, schema.nullable()).optional();
const str = (max) => opt(z.string().trim().max(max));
const int = (min, max) => opt(z.coerce.number({ invalid_type_error: 'Enter a number' }).int().min(min).max(max));
const amount = opt(z.coerce.number({ invalid_type_error: 'Enter a number' }).min(0).max(1e13));
const flag = opt(z.boolean());
const pick = (...values) => opt(z.enum(values));
const url = (max) => z.string().max(max).refine(isSafeUrl, UNSAFE_URL_MESSAGE);

const groups = {
  location: z.object({
    country: str(60), district: str(80), street: str(160), show_street: flag, door_number: str(40), survey_number: str(80),
    landmark: str(160), map_url: opt(url(600)),
    approx_latitude: opt(z.coerce.number().min(-90).max(90)), approx_longitude: opt(z.coerce.number().min(-180).max(180)),
  }),
  specs: z.object({ total_area: amount, plot_area: amount, road_width: int(0, 1000), covered_parking: int(0, 500), open_parking: int(0, 500), water: str(120), electricity: str(120) }),
  residential: z.object({ building_name: str(120), lift: flag, floors: int(0, 200), garden: flag, water_source: str(120) }),
  land: z.object({ length: amount, width: amount, corner_plot: flag, classification: str(80), layout_approval: pick('approved', 'applied', 'not-approved') }),
  commercial: z.object({ subtype: str(80), power_capacity: str(60), washroom: flag, road_access: str(120) }),
  warehouse: z.object({ ceiling_height: int(0, 500), loading_access: str(160), truck_access: flag, office_space: flag, storage: str(200) }),
  pg: z.object({ sharing_type: pick('single', 'double', 'triple', 'four-plus'), total_rooms: int(0, 1000), available_beds: int(0, 5000), food: pick('included', 'optional', 'not-available'), gender_preference: pick('any', 'male', 'female') }),
  pricing: z.object({ area_basis: pick('built-up', 'carpet', 'plot', 'total'), advance: amount, security_deposit: amount, brokerage: str(120), payment_terms: str(500), owner_min_price: amount }),
};

const ownerInfo = z.object({
  name: str(120),
  mobile: opt(z.string().regex(/^[0-9]{10}$/, 'Enter a valid 10 digit mobile number')),
  email: opt(z.string().email('Enter a valid email').max(160)),
  ownership_type: pick('single', 'joint'),
  address: str(500),
  joint_owners: str(500),
  declared: z.boolean().optional(),
});

const image = z.union([
  url(400).transform((u) => ({ url: u })),
  z.object({ url: url(400), category: z.enum(IMAGE_CATEGORIES).optional(), caption: z.string().trim().max(160).optional(), alt: z.string().trim().max(160).optional() }),
]);

const shape = {
  title: z.string({ required_error: 'Enter a listing title' }).trim().min(8, 'Title should be at least 8 characters').max(200),
  description: str(5000),
  purpose: z.enum(PURPOSES),
  property_type: z.enum(PROPERTY_TYPES),
  bhk: int(0, 20), bathrooms: int(0, 20), balconies: int(0, 20),
  furnishing: pick('unfurnished', 'semi-furnished', 'fully-furnished'),
  facing: str(30), floor_no: int(-5, 200), total_floors: int(0, 200), age_years: int(0, 100),
  possession: pick('ready-to-move', 'under-construction'),
  condition: pick('new', 'excellent', 'good', 'needs-work'),
  availability: pick(...AVAILABILITY),
  availability_date: opt(z.coerce.date({ invalid_type_error: 'Enter a valid date' })),
  rera_number: str(80),
  built_up_area: opt(z.coerce.number({ invalid_type_error: 'Enter the area as a number' }).int().min(1, 'Enter the area')),
  carpet_area: int(0, 1e9),
  area_unit: z.enum(['sqft', 'sqyd', 'acre', 'cent', 'sqm']),
  price: z.coerce.number({ invalid_type_error: 'Enter the price as a number' }).int().min(1, 'Enter the price'),
  price_negotiable: z.coerce.boolean(),
  maintenance: int(0, 1e12),
  address: str(255),
  locality: z.string({ required_error: 'Enter the locality' }).trim().min(2, 'Enter the locality').max(120),
  city: z.string({ required_error: 'Enter the city' }).trim().min(2, 'Enter the city').max(80),
  state: str(80), pincode: str(10),
  latitude: opt(z.coerce.number().min(-90).max(90)),
  longitude: opt(z.coerce.number().min(-180).max(180)),
  amenities: z.array(z.string().trim().max(80)).max(60),
  cover_image: opt(url(400)),
  images: z.array(image).max(MAX_IMAGES, `A listing can have at most ${MAX_IMAGES} images`),
  tour_embed: z.string().max(4000).nullable(),
  video_url: opt(url(600)),
  floor_plan_url: opt(url(400)),
  status: z.enum(['active', 'sold', 'rented', 'inactive']),
  location: groups.location, specs: groups.specs, residential: groups.residential, land: groups.land,
  commercial: groups.commercial, warehouse: groups.warehouse, pg: groups.pg, pricing: groups.pricing,
  owner_info: ownerInfo,
};

const REQUIRED = ['title', 'purpose', 'property_type', 'price', 'locality', 'city'];
const optionalShape = Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, v.optional()]));

const createInput = z.object({
  ...optionalShape,
  ...Object.fromEntries(REQUIRED.map((k) => [k, shape[k]])),
  area_unit: shape.area_unit.default('sqft'),
  submission_key: z.string().min(8).max(80).optional(),
}).superRefine((d, ctx) => {
  if (!d.built_up_area && !d.specs?.total_area && !d.specs?.plot_area) {
    ctx.addIssue({ code: 'custom', path: ['built_up_area'], message: 'Enter the area' });
  }
  for (const [a, b, path] of [[d.latitude, d.longitude, 'latitude'], [d.location?.approx_latitude, d.location?.approx_longitude, 'location.approx_latitude']]) {
    if ((a ?? null) === null !== ((b ?? null) === null)) ctx.addIssue({ code: 'custom', path: path.split('.'), message: 'Give both latitude and longitude, or neither' });
  }
});

const updateInput = z.object(optionalShape);

/* ------------------------------------------------------ what applies where */

const NO_ROOMS = ['plot', 'warehouse'];
const HOMES = ['apartment', 'villa', 'independent-house', 'farmhouse'];

/** The grouped details that make sense for this kind of listing. */
function groupsFor(type, purpose) {
  const out = ['location', 'specs', 'pricing'];
  if (HOMES.includes(type)) out.push('residential');
  if (['plot', 'farmhouse'].includes(type)) out.push('land');
  if (['office', 'shop'].includes(type)) out.push('commercial');
  if (type === 'warehouse') out.push('warehouse');
  if (purpose === 'pg') out.push('pg');
  return out;
}

const TYPE_GROUPS = ['residential', 'land', 'commercial', 'warehouse', 'pg'];
const ROOM_FIELDS = ['bhk', 'bathrooms', 'balconies', 'furnishing'];

const camel = (k) => k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

const FLAT = {
  title: 'title', description: 'description', purpose: 'purpose', property_type: 'propertyType', bhk: 'bhk',
  bathrooms: 'bathrooms', balconies: 'balconies', furnishing: 'furnishing', facing: 'facing', floor_no: 'floorNo',
  total_floors: 'totalFloors', age_years: 'ageYears', possession: 'possession', condition: 'condition',
  availability_date: 'availabilityDate', rera_number: 'reraNumber', built_up_area: 'builtUpArea',
  carpet_area: 'carpetArea', area_unit: 'areaUnit', price: 'price', price_negotiable: 'priceNegotiable',
  maintenance: 'maintenance', address: 'address', locality: 'locality', city: 'city', state: 'state',
  pincode: 'pincode', latitude: 'latitude', longitude: 'longitude', amenities: 'amenities',
  video_url: 'videoUrl', floor_plan_url: 'floorPlanUrl',
};

/**
 * Turns checked input into `{ 'dotted.path': value }`; null means "clear it".
 * Details that do not apply to the resulting kind of listing are dropped.
 */
function toColumns(d, { type, purpose }) {
  const out = {};
  for (const [key, column] of Object.entries(FLAT)) {
    if (d[key] === undefined) continue;
    if (NO_ROOMS.includes(type) && ROOM_FIELDS.includes(key)) continue;
    out[column] = d[key];
  }
  const applies = groupsFor(type, purpose);
  for (const name of Object.keys(groups)) {
    if (!d[name] || !applies.includes(name)) continue;
    for (const [key, value] of Object.entries(d[name])) {
      if (value !== undefined) out[`${name}.${camel(key)}`] = value;
    }
  }
  const info = d.owner_info;
  if (info) {
    for (const key of ['name', 'mobile', 'email', 'ownership_type']) {
      if (info[key] !== undefined) out[`ownerInfo.${camel(key)}`] = info[key];
    }
    if (info.address !== undefined) out['ownerInfo.addressEnc'] = info.address ? sealText(info.address) : null;
    if (info.joint_owners !== undefined) out['ownerInfo.jointOwnersEnc'] = info.joint_owners ? sealText(info.joint_owners) : null;
    if (info.declared) out['ownerInfo.declaredAt'] = new Date();
  }
  return out;
}

/** { a: 1, 'b.c': 2 } → { a: 1, b: { c: 2 } }, leaving out cleared values. */
function nest(columns) {
  const out = {};
  for (const [path, value] of Object.entries(columns)) {
    if (value === null) continue;
    const [head, tail] = path.split('.');
    if (tail) (out[head] ||= {})[tail] = value; else out[head] = value;
  }
  return out;
}

module.exports = {
  PROPERTY_TYPES, PURPOSES, IMAGE_CATEGORIES, MAX_IMAGES, TYPE_GROUPS, ROOM_FIELDS, NO_ROOMS,
  createInput, updateInput, groupsFor, toColumns, nest,
};
