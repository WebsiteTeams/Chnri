// What rental requests may contain, and what goes back out. zod drops unknown
// keys, so organization, owner and counters can never arrive from a request.
const { z } = require('zod');
const models = require('../../models/rental');
const { isSafeUrl, UNSAFE_URL_MESSAGE } = require('../../utils/safeUrl');
const { objectId, HttpError } = require('../../utils/helpers');

const text = (max) => z.string().trim().max(max, `Keep this under ${max} characters`);
const required = (max, message) => text(max).min(1, message);
const optional = (max) => text(max).nullable().optional();
const email = z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email').max(160)]).nullable().optional();
const phone = z.union([z.literal(''), z.string().trim().regex(/^[0-9+()\-\s]{7,20}$/, 'Enter a valid phone number')]).nullable().optional();
const number = (min, max, message) => z.number({ invalid_type_error: message }).min(min, message).max(max, message);
const money = number(0, 100000000, 'Enter an amount of 0 or more').nullable().optional();
const list = (max) => z.array(required(60, 'Remove the empty entry')).max(max).optional();
const images = z.array(required(400, 'Remove the empty image')
  .refine((u) => isSafeUrl(u) && /^(https?:\/\/|\/uploads\/)/i.test(u), UNSAFE_URL_MESSAGE)).max(20, 'At most 20 images').optional();

const organization = z.object({ name: required(160, 'Enter the organization name').min(2, 'Enter the organization name'), phone, email });

const details = z.object({
  gender_policy: z.enum(['male', 'female', 'any']).nullable().optional(),
  food_included: z.boolean().nullable().optional(),
  gate_closing_time: z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time, such as 22:30')]).nullable().optional(),
  notice_period_days: number(0, 365, 'Notice period is 0 to 365 days').int().nullable().optional(),
  total_units: number(0, 2000, 'Enter the number of units').int().nullable().optional(),
  parking_slots: number(0, 2000, 'Enter the number of parking slots').int().nullable().optional(),
});

const SHARED_LIVING = ['gender_policy', 'food_included', 'gate_closing_time', 'notice_period_days'];
const WHOLE_UNITS = ['total_units', 'parking_slots', 'notice_period_days'];
const DETAIL_FIELDS = { pg: SHARED_LIVING, hostel: SHARED_LIVING, coliving: SHARED_LIVING, apartment: WHOLE_UNITS, flat: WHOLE_UNITS };
const DETAIL_PATHS = {
  gender_policy: 'genderPolicy', food_included: 'foodIncluded', gate_closing_time: 'gateClosingTime',
  notice_period_days: 'noticePeriodDays', total_units: 'totalUnits', parking_slots: 'parkingSlots',
};

const property = z.object({
  name: required(160, 'Enter the property name'),
  type: z.enum(models.PROPERTY_TYPES, { errorMap: () => ({ message: 'Choose the property type' }) }),
  description: optional(4000),
  address: z.object({
    line1: optional(255), locality: required(120, 'Enter the locality'), city: required(80, 'Enter the city'), state: optional(80),
    pincode: z.union([z.literal(''), z.string().trim().regex(/^\d{6}$/, 'Pincode has 6 digits')]).nullable().optional(),
  }),
  latitude: number(-90, 90, 'Latitude is between -90 and 90').nullable().optional(),
  longitude: number(-180, 180, 'Longitude is between -180 and 180').nullable().optional(),
  contact: z.object({ name: optional(120), phone, email }).optional(),
  amenities: list(60),
  images,
  details: details.optional(),
  listing_id: objectId('Choose one of your listings').optional(),
});

const floor = z.object({
  number: number(-5, 100, 'Floor number is between -5 and 100').int('Floor number is a whole number'),
  name: optional(60), description: optional(500), status: z.enum(['active', 'inactive']).optional(),
});

const sharing = z.enum(models.SHARING, { errorMap: () => ({ message: 'Choose the sharing type' }) });
const capacity = number(1, 40, 'A room holds 1 to 40 beds').int().optional();
const roomFields = { category: optional(60), sharing, capacity, ac: z.boolean().optional(), facilities: list(30), rent: money, deposit: money };
const room = z.object({ floor_id: objectId('Choose a floor'), number: required(20, 'Enter the room number'), ...roomFields, images, status: z.enum(['active', 'inactive']).optional() });

const FIXED_CAPACITY = { single: 1, double: 2, triple: 3 };
function capacityFor(kind, asked) {
  if (FIXED_CAPACITY[kind]) return FIXED_CAPACITY[kind];
  if (!asked || asked < 4) throw new HttpError(422, 'A dormitory holds at least 4 beds. Enter its capacity.');
  return asked;
}

const bed = z.object({ number: required(20, 'Enter the bed number'), category: optional(60), rent: money, deposit: money });
const bedCount = z.object({ count: number(1, 40, 'Add 1 to 40 beds at a time').int() });
const day = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date')]).nullable().optional();
const bedStatus = z.object({
  status: z.enum(models.BED_STATUSES, { errorMap: () => ({ message: 'Choose a bed status' }) }),
  note: optional(300), available_from: day,
});

const bulk = z.object({
  floor_from: floor.shape.number, floor_to: floor.shape.number,
  rooms_per_floor: number(0, 40, 'Add 0 to 40 rooms on each floor').int(),
  ...roomFields, create_beds: z.boolean().optional(), dry_run: z.boolean().optional(),
});

const invite = z.object({
  email: z.string().trim().toLowerCase().email('Enter their email address').max(160),
  role: z.enum(models.STAFF_ROLES, { errorMap: () => ({ message: 'Choose a role' }) }),
  all_properties: z.boolean().optional(),
  property_ids: z.array(objectId()).max(200).optional(),
});
const memberChange = invite.omit({ email: true }).partial().extend({ disabled: z.boolean().optional() });

/** Request fields → document paths, keeping only the details the type uses. */
function propertyPaths(data, type) {
  const out = {};
  for (const key of ['name', 'type', 'description', 'latitude', 'longitude', 'amenities', 'images']) if (data[key] !== undefined) out[key] = data[key];
  for (const group of ['address', 'contact']) for (const [k, v] of Object.entries(data[group] || {})) if (v !== undefined) out[`${group}.${k}`] = v;
  const allowed = DETAIL_FIELDS[type];
  for (const [key, path] of Object.entries(DETAIL_PATHS)) {
    if (!allowed.includes(key)) out[`details.${path}`] = undefined;
    else if (data.details?.[key] !== undefined) out[`details.${path}`] = data.details[key] === '' ? null : data.details[key];
  }
  return out;
}

const id = (v) => (v ? String(v) : null);
const none = (v) => (v === undefined || v === '' ? null : v);

const shapeOrganization = (o) => ({ id: id(o._id), name: o.name, phone: o.phone || '', email: o.email || '', status: o.status });

function shapeProperty(p, counts) {
  const d = p.details || {};
  return {
    id: id(p._id), organization_id: id(p.organization), name: p.name, type: p.type, description: p.description || '',
    address: { line1: p.address?.line1 || '', locality: p.address?.locality || '', city: p.address?.city || '', state: p.address?.state || '', pincode: p.address?.pincode || '' },
    latitude: none(p.latitude), longitude: none(p.longitude),
    contact: { name: p.contact?.name || '', phone: p.contact?.phone || '', email: p.contact?.email || '' },
    amenities: p.amenities || [], images: p.images || [],
    details: Object.fromEntries(Object.entries(DETAIL_PATHS).filter(([k]) => DETAIL_FIELDS[p.type].includes(k)).map(([k, path]) => [k, none(d[path])])),
    status: p.status, archived: !!p.archivedAt, listing_id: id(p.listing), created_at: p.createdAt, updated_at: p.updatedAt,
    ...(counts ? { counts } : {}),
  };
}

const shapeFloor = (f) => ({ id: id(f._id), number: f.number, name: f.name || '', description: f.description || '', status: f.status, room_count: f.roomCount });

const pricing = (doc, show) => (show ? { rent: none(doc.rent), deposit: none(doc.deposit) } : {});

const shapeRoom = (r, show) => ({
  id: id(r._id), floor_id: id(r.floor), number: r.number, category: r.category || '', sharing: r.sharing, capacity: r.capacity,
  bed_count: r.bedCount, ac: !!r.ac, facilities: r.facilities || [], images: r.images || [], status: r.status, ...pricing(r, show),
});

const shapeBed = (b, r, show) => ({
  id: id(b._id), room_id: id(b.room), number: b.number, category: b.category || '', status: b.status,
  available_from: b.availableFrom ? b.availableFrom.toISOString().slice(0, 10) : null, status_note: b.statusNote || '',
  ...pricing(b, show),
  ...(show ? { effective_rent: none(b.rent ?? r?.rent), effective_deposit: none(b.deposit ?? r?.deposit) } : {}),
});

module.exports = {
  organization, property, floor, room, bed, bedCount, bedStatus, bulk, invite, memberChange,
  capacityFor, propertyPaths, shapeOrganization, shapeProperty, shapeFloor, shapeRoom, shapeBed, DETAIL_FIELDS,
};
