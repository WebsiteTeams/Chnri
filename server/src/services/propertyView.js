// What of a listing goes out, and to whom. Every route that returns a property
// builds it here, so a private field cannot be public on one page and hidden on
// another.
//
//   publicProperty   anyone. An explicit list of fields: a field added to the
//                    model stays private until it is named here.
//   managerProperty  the lister, an admin, or the employee in charge of them.
//   staffExtras      admin / that employee only: reviewer notes and decisions.
const { lifecycleOf } = require('./propertyLifecycle');
const { openText } = require('../utils/fileCrypto');
const { toSnakeCase } = require('../utils/helpers');

const SQFT_PER = { sqft: 1, sqyd: 9, cent: 435.6, acre: 43560, sqm: 10.7639 };

const idOf = (v) => (v ? String(v._id || v) : null);
const plain = (doc) => (doc?.toObject ? doc.toObject() : doc);
const isSale = (p) => p.purpose === 'sale';

/** The area a listing is mainly described by. */
const primaryArea = (p) => p.builtUpArea || p.specs?.plotArea || p.specs?.totalArea || null;

/** Price per unit of area, on the basis the lister chose. null when that area
 *  is not given, or for anything but a sale: a rent has no such rate. */
function rateOf(p) {
  if (!isSale(p) || !p.price) return { basis: null, rate: null };
  const areas = { 'built-up': p.builtUpArea, carpet: p.carpetArea, plot: p.specs?.plotArea, total: p.specs?.totalArea };
  const basis = p.pricing?.areaBasis || (p.builtUpArea ? 'built-up' : null);
  const area = basis ? areas[basis] : null;
  return area > 0 ? { basis, rate: Math.round(p.price / area) } : { basis: null, rate: null };
}

/** A grouped sub-record with snake_case keys, or undefined when it is empty. */
function group(source, keys) {
  if (!source) return undefined;
  const picked = {};
  for (const k of keys) if (source[k] !== undefined && source[k] !== null && source[k] !== '') picked[k] = source[k];
  return Object.keys(picked).length ? toSnakeCase(picked) : undefined;
}

const SPEC_KEYS = ['totalArea', 'plotArea', 'roadWidth', 'coveredParking', 'openParking', 'water', 'electricity'];
const RESIDENTIAL_KEYS = ['buildingName', 'lift', 'floors', 'garden', 'waterSource'];
const LAND_KEYS = ['length', 'width', 'cornerPlot', 'classification', 'layoutApproval'];
const COMMERCIAL_KEYS = ['subtype', 'powerCapacity', 'washroom', 'roadAccess'];
const WAREHOUSE_KEYS = ['ceilingHeight', 'loadingAccess', 'truckAccess', 'officeSpace', 'storage'];
const PG_KEYS = ['sharingType', 'totalRooms', 'availableBeds', 'food', 'genderPreference'];
const PRICING_KEYS = ['advance', 'securityDeposit', 'brokerage', 'paymentTerms'];

function ownerFields(user) {
  if (!user || !user.name) return user ? { owner_id: idOf(user) } : {};
  const out = {
    owner_id: idOf(user), owner_name: user.name, owner_role: user.role, owner_company: user.companyName,
    owner_avatar: user.avatarUrl, owner_verified: user.isVerified, owner_experience: user.experienceYears,
  };
  // present only when the route loaded them; it then applies the contact rule
  if (user.phone) out.owner_phone = user.phone;
  if (user.email) out.owner_email = user.email;
  return out;
}

function publicProperty(doc) {
  const p = plain(doc);
  if (!p) return null;
  const { basis, rate } = rateOf(p);
  const loc = p.location || {};
  const out = {
    id: idOf(p), _id: idOf(p),
    title: p.title, slug: p.slug, description: p.description,
    purpose: p.purpose, property_type: p.propertyType,
    bhk: p.bhk, bathrooms: p.bathrooms ?? null, balconies: p.balconies ?? null,
    furnishing: p.furnishing, facing: p.facing, floor_no: p.floorNo, total_floors: p.totalFloors,
    age_years: p.ageYears, possession: p.possession, condition: p.condition,
    built_up_area: p.builtUpArea, carpet_area: p.carpetArea, area_unit: p.areaUnit,
    price: p.price, price_negotiable: p.priceNegotiable, maintenance: p.maintenance,
    locality: p.locality, city: p.city, state: p.state, pincode: p.pincode,
    amenities: Array.isArray(p.amenities) ? p.amenities : (p.amenities ? [p.amenities] : []),
    cover_image: p.coverImage, tour_url: p.tourUrl, tour_provider: p.tourProvider,
    video_url: p.videoUrl, floor_plan_url: p.floorPlanUrl, rera_number: p.reraNumber,
    is_featured: p.isFeatured, is_elite: !!p.isElite, is_verified: p.isVerified, status: p.status,
    availability: lifecycleOf(p).availability, availability_date: p.availabilityDate,
    views: p.views, created_at: p.createdAt, updated_at: p.updatedAt,
    location: group({ ...loc, street: loc.showStreet ? loc.street : undefined },
      ['country', 'district', 'street', 'landmark', 'approxLatitude', 'approxLongitude']),
    specs: group(p.specs, SPEC_KEYS),
    residential: group(p.residential, RESIDENTIAL_KEYS),
    land: group(p.land, LAND_KEYS),
    commercial: group(p.commercial, COMMERCIAL_KEYS),
    warehouse: group(p.warehouse, WAREHOUSE_KEYS),
    pg: group(p.pg, PG_KEYS),
    pricing: { ...group(p.pricing, PRICING_KEYS), area_basis: basis, rate_per_unit: rate },
    ...ownerFields(p.user),
  };
  if (p.image_count !== undefined) out.image_count = p.image_count;
  if (p.images) out.images = p.images;
  return out;
}

function ownerDetails(info) {
  if (!info) return undefined;
  return {
    name: info.name, mobile: info.mobile, email: info.email, ownership_type: info.ownershipType,
    address: openText(info.addressEnc), joint_owners: openText(info.jointOwnersEnc), declared_at: info.declaredAt,
  };
}

const historyOf = (v) => (v?.history || []).map((h) => ({
  action: h.action, from: h.from, to: h.to, note: h.note, by_role: h.byRole, at: h.at,
  by_name: h.by?.name,
}));

function managerProperty(doc) {
  const p = plain(doc);
  if (!p) return null;
  const base = publicProperty(p);
  const v = p.verification || {};
  return {
    ...base,
    address: p.address, latitude: p.latitude, longitude: p.longitude,
    location: toSnakeCase(p.location || {}),
    pricing: { ...base.pricing, area_basis: p.pricing?.areaBasis || null, owner_min_price: p.pricing?.ownerMinPrice },
    owner_info: ownerDetails(p.ownerInfo),
    lifecycle: lifecycleOf(p),
    review_note: p.reviewNote || null,
    reviewed_at: p.reviewedAt || null,
    verification: {
      content_revision: v.contentRevision || 0,
      submitted_at: v.submittedAt || p.createdAt,
      location_status: v.locationStatus || 'pending',
      legal_status: v.legalStatus || 'pending',
      ownership_status: v.ownershipStatus || 'pending',
      info_request: v.infoRequest?.message ? { message: v.infoRequest.message, at: v.infoRequest.at } : null,
      history: historyOf(v).map(({ by_name, ...h }) => h),
      checklist: !!v.checklist,
    },
  };
}

function staffExtras(doc) {
  const p = plain(doc);
  const v = p.verification || {};
  const person = (u) => (u ? { id: idOf(u), name: u.name, role: u.role } : null);
  return {
    reviewer: person(v.reviewer),
    assigned_at: v.assignedAt || null,
    reviewed_by: person(p.reviewedBy),
    approved_at: v.approvedAt || null,
    override_reason: v.overrideReason || null,
    internal_notes: (v.internalNotes || []).map((n) => ({ text: n.text, at: n.at, by_name: n.by?.name })),
    history: historyOf(v),
  };
}

module.exports = { SQFT_PER, primaryArea, rateOf, publicProperty, managerProperty, staffExtras };
