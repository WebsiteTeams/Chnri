// The property form's data: which details apply to which kind of listing, and
// the translation between the form, the API and back. No React here.

export const NO_ROOMS = ['plot', 'warehouse'];
export const HOMES = ['apartment', 'villa', 'independent-house', 'farmhouse'];
export const LAND = ['plot', 'farmhouse'];
export const COMMERCIAL = ['office', 'shop'];
export const isRentalPurpose = (purpose) => ['rent', 'pg', 'lease'].includes(purpose);

export function groupsFor(type, purpose) {
  const out = ['location', 'specs', 'pricing'];
  if (HOMES.includes(type)) out.push('residential');
  if (LAND.includes(type)) out.push('land');
  if (COMMERCIAL.includes(type)) out.push('commercial');
  if (type === 'warehouse') out.push('warehouse');
  if (purpose === 'pg') out.push('pg');
  return out;
}

const GROUP_FIELDS = {
  location: ['country', 'district', 'street', 'show_street', 'door_number', 'survey_number', 'landmark', 'approx_latitude', 'approx_longitude'],
  specs: ['total_area', 'plot_area', 'road_width', 'covered_parking', 'open_parking', 'water', 'electricity'],
  residential: ['building_name', 'lift', 'floors', 'garden', 'water_source'],
  land: ['length', 'width', 'corner_plot', 'classification', 'layout_approval'],
  commercial: ['subtype', 'power_capacity', 'washroom', 'road_access'],
  warehouse: ['ceiling_height', 'loading_access', 'truck_access', 'office_space', 'storage'],
  pg: ['sharing_type', 'total_rooms', 'available_beds', 'food', 'gender_preference'],
  pricing: ['area_basis', 'advance', 'security_deposit', 'brokerage', 'payment_terms', 'owner_min_price'],
};
const BOOLEANS = ['show_street', 'lift', 'garden', 'corner_plot', 'washroom', 'truck_access', 'office_space'];

const FLAT = [
  'title', 'description', 'purpose', 'property_type', 'bhk', 'bathrooms', 'balconies', 'furnishing', 'facing',
  'floor_no', 'total_floors', 'age_years', 'possession', 'condition', 'availability', 'availability_date',
  'rera_number', 'built_up_area', 'carpet_area', 'area_unit', 'price', 'price_negotiable', 'maintenance',
  'address', 'locality', 'city', 'state', 'pincode', 'latitude', 'longitude', 'video_url', 'floor_plan_url',
];
const ROOMS = ['bhk', 'bathrooms', 'balconies', 'furnishing'];
const OWNER = ['name', 'mobile', 'email', 'ownership_type', 'address', 'joint_owners'];

const emptyGroup = (name) => Object.fromEntries(GROUP_FIELDS[name].map((k) => [k, BOOLEANS.includes(k) ? false : '']));

export function blankForm(prefill = {}) {
  const form = {
    ...Object.fromEntries(FLAT.map((k) => [k, ''])),
    purpose: 'sale', property_type: 'apartment', possession: 'ready-to-move', area_unit: 'sqft',
    price_negotiable: false, city: 'Chennai', state: 'Tamil Nadu',
    amenities: [], images: [], cover_image: '', tour_embed: '',
    owner_info: { ...Object.fromEntries(OWNER.map((k) => [k, ''])), ownership_type: 'single', declared: false },
  };
  for (const name of Object.keys(GROUP_FIELDS)) form[name] = emptyGroup(name);
  form.location.country = 'India';
  return { ...form, ...Object.fromEntries(Object.entries(prefill).filter(([, v]) => v)) };
}

const text = (v) => (v === null || v === undefined ? '' : v);

/** The private (`/manage`) view of a listing, as form state. */
export function fromProperty(p) {
  const form = blankForm();
  for (const k of FLAT) form[k] = text(p[k]);
  form.price_negotiable = !!p.price_negotiable;
  form.availability_date = p.availability_date ? String(p.availability_date).slice(0, 10) : '';
  form.amenities = Array.isArray(p.amenities) ? p.amenities : [];
  form.images = (p.images || []).map((i) => ({ url: i.url, category: i.category || 'gallery', caption: i.caption || '', alt: i.alt || '' }));
  form.cover_image = p.cover_image || form.images[0]?.url || '';
  form.tour_embed = p.tour_url || '';
  for (const name of Object.keys(GROUP_FIELDS)) {
    for (const k of GROUP_FIELDS[name]) {
      const v = p[name]?.[k];
      form[name][k] = BOOLEANS.includes(k) ? !!v : text(v);
    }
  }
  const info = p.owner_info || {};
  for (const k of OWNER) form.owner_info[k] = text(info[k]);
  form.owner_info.ownership_type = info.ownership_type || 'single';
  form.owner_info.declared = !!info.declared_at;
  return form;
}

const empty = (v) => v === '' || v === null || v === undefined;

/**
 * The request body. A new listing leaves empty fields out; an edit sends them
 * as '' so that clearing a field really clears it.
 */
export function toPayload(form, { editing = false, submissionKey } = {}) {
  const out = {};
  const type = form.property_type;
  const keepRequired = ['title', 'purpose', 'property_type', 'price', 'locality', 'city', 'area_unit'];
  for (const k of FLAT) {
    if (NO_ROOMS.includes(type) && ROOMS.includes(k)) continue;
    if (k === 'availability' && empty(form[k])) continue;
    if (!editing && empty(form[k])) continue;
    if (editing && empty(form[k]) && keepRequired.includes(k)) continue;
    out[k] = form[k];
  }
  for (const name of groupsFor(type, form.purpose)) {
    const g = {};
    for (const k of GROUP_FIELDS[name]) {
      const v = form[name][k];
      if (editing || (BOOLEANS.includes(k) ? v === true : !empty(v))) g[k] = v;
    }
    if (Object.keys(g).length) out[name] = g;
  }
  const info = {};
  for (const k of OWNER) if (editing || !empty(form.owner_info[k])) info[k] = form.owner_info[k];
  if (form.owner_info.ownership_type !== 'joint') info.joint_owners = editing ? '' : undefined;
  if (form.owner_info.declared) info.declared = true;
  out.owner_info = info;

  out.amenities = form.amenities;
  out.images = form.images.map(({ url, category, caption, alt }) => ({ url, category, caption, alt }));
  const cover = form.images.some((i) => i.url === form.cover_image) ? form.cover_image : form.images[0]?.url;
  if (cover) out.cover_image = cover;
  if (editing || form.tour_embed) out.tour_embed = form.tour_embed || '';
  if (submissionKey) out.submission_key = submissionKey;
  return out;
}

export const STEPS = ['Basics', 'Specifications', 'Location', 'Pricing', 'Media', 'Documents', 'Owner & declaration'];

/** { field: message } for one step of the form. */
export function stepErrors(form, step, { needsDeclaration = true } = {}) {
  const e = {};
  const num = (v) => Number(v);
  const need = (key, ok, message) => { if (!ok) e[key] = message; };
  if (step === 0) {
    need('title', String(form.title).trim().length >= 8, 'Title should be at least 8 characters');
  }
  if (step === 1) {
    const area = [form.built_up_area, form.specs.plot_area, form.specs.total_area].some((v) => num(v) > 0);
    need('built_up_area', area, 'Enter at least one area: built-up, plot or total');
  }
  if (step === 2) {
    need('locality', String(form.locality).trim().length >= 2, 'Enter the locality');
    need('city', !!form.city, 'Choose the city');
    for (const [a, b, key] of [[form.latitude, form.longitude, 'latitude'], [form.location.approx_latitude, form.location.approx_longitude, 'location.approx_latitude']]) {
      need(key, empty(a) === empty(b), 'Give both latitude and longitude, or neither');
    }
  }
  if (step === 3) need('price', num(form.price) >= 1, 'Enter the amount in rupees');
  if (step === 6) {
    need('owner_info.mobile', empty(form.owner_info.mobile) || /^[0-9]{10}$/.test(form.owner_info.mobile), 'Enter a 10 digit mobile number');
    if (needsDeclaration) need('owner_info.declared', form.owner_info.declared, 'Confirm the declaration to submit');
  }
  return e;
}

/** The first step with a problem, and all its problems; null when the form is complete. */
export function firstProblem(form, options) {
  for (let step = 0; step < STEPS.length; step += 1) {
    const errors = stepErrors(form, step, options);
    if (Object.keys(errors).length) return { step, errors };
  }
  return null;
}

/** How complete a listing looks to a buyer: { percent, todo: [{ step, label }] }.
 *  A guide for the lister only; it decides nothing. */
export function listingStrength(form, { editing = false, documents = 0 } = {}) {
  const filled = (v) => !empty(v) && String(v).trim() !== '';
  const rooms = !NO_ROOMS.includes(form.property_type);
  const checks = [
    [0, 'Write a clear title', String(form.title).trim().length >= 8, 10],
    [0, 'Describe the property in a few sentences', String(form.description).trim().length >= 80, 10],
    [1, 'Enter the area', [form.built_up_area, form.specs.plot_area, form.specs.total_area].some((v) => Number(v) > 0), 10],
    rooms && [1, 'Add bedrooms or furnishing', filled(form.bhk) || filled(form.furnishing), 5],
    [1, 'Pick at least three amenities', form.amenities.length >= 3, 5],
    [2, 'Name the locality', String(form.locality).trim().length >= 2, 10],
    [2, 'Add a landmark or pincode', filled(form.location.landmark) || filled(form.pincode), 5],
    [3, 'Set the price', Number(form.price) >= 1, 15],
    [4, 'Add a photo', form.images.length >= 1, 15],
    [4, 'Show five or more photos', form.images.length >= 5, 10],
    // a saved listing keeps its documents on the server; they are not counted here
    !editing && form.purpose === 'sale' && [5, 'Attach the ownership documents', documents >= 3, 5],
    !editing && [6, 'Confirm the owner declaration', !!form.owner_info.declared, 5],
  ].filter(Boolean);
  const total = checks.reduce((sum, c) => sum + c[3], 0);
  const done = checks.reduce((sum, c) => sum + (c[2] ? c[3] : 0), 0);
  return { percent: Math.round((done / total) * 100), todo: checks.filter((c) => !c[2]).map(([step, label]) => ({ step, label })) };
}
