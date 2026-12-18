// The property details a microsite's About section can show. The lister picks
// which ones and in what order. Values come from the listing unless the lister
// types their own for this microsite; the listing itself is never changed. All pure.
// `f` is utils/format.js, handed in so this stays loadable without the app.

export const DETAIL_LENGTH = 60;

const given = (v) => v !== undefined && v !== null && v !== '';
const words = (v, f) => (v ? f.titleCase(v).replace(/-/g, ' ') : null);

// key, name, shown as a card or a table row, value from the listing
const PROPERTY = [
  ['bedrooms', 'Bedrooms', 'card', (p) => (p.bhk ? `${p.bhk} BHK` : null)],
  ['bathrooms', 'Bathrooms', 'card', (p) => p.bathrooms || null],
  ['built_up_area', 'Built-up area', 'card', (p, f) => (p.built_up_area ? f.area(p.built_up_area, p.area_unit) : null)],
  ['furnishing', 'Furnishing', 'card', (p, f) => words(p.furnishing, f)],
  ['facing', 'Facing', 'card', (p, f) => words(p.facing, f)],
  ['floor', 'Floor', 'card', (p) => (given(p.floor_no) ? `${p.floor_no} of ${p.total_floors || '—'}` : null)],
  ['possession', 'Possession', 'card', (p, f) => words(p.possession, f)],
  ['property_type', 'Property type', 'row', (p, f) => (p.property_type ? f.titleCase(p.property_type) : null)],
  ['carpet_area', 'Carpet area', 'row', (p, f) => (p.carpet_area ? f.area(p.carpet_area, p.area_unit) : null)],
  ['age', 'Age', 'row', (p) => (given(p.age_years) ? `${p.age_years} years` : null)],
  ['maintenance', 'Maintenance', 'row', (p, f) => (p.maintenance ? `${f.rupees(p.maintenance)} / month` : null)],
];

const PROJECT = [
  ['configuration', 'Configuration', 'card', (p) => p.configuration || null],
  ['total_units', 'Total units', 'card', (p) => p.total_units || null],
  ['towers', 'Towers', 'card', (p) => p.towers || null],
  ['area_range', 'Area range', 'card', (p) => (p.min_area && p.max_area ? `${p.min_area}–${p.max_area} sqft` : null)],
  ['possession', 'Possession', 'card', (p, f) => (p.possession_on ? f.shortDate(p.possession_on) : null)],
  ['property_type', 'Project type', 'row', (p, f) => (p.property_type ? f.titleCase(p.property_type) : null)],
  ['rera', 'RERA number', 'row', (p) => p.rera_no || null],
];

/** Every detail for this kind of listing; `value` is null when it states none. */
export const listingDetails = (p, f) => (p.entity_type === 'project' ? PROJECT : PROPERTY)
  .map(([key, label, kind, read]) => ({ key, label, kind, value: read(p, f) }));

const typed = (own, key) => (typeof own?.[key] === 'string' ? own[key].trim().slice(0, DETAIL_LENGTH) : '');

/** The details the lister has on the section, in order. `chosen` is the saved
 *  list of keys; without one, everything that has a value, in the usual order.
 *  `value` is what the page says: the lister's wording (`own`) when given,
 *  else the listing's (`listing`), else null. */
export function pickedDetails(p, chosen, own, f) {
  const all = listingDetails(p, f).map((d) => {
    const mine = typed(own, d.key);
    const edited = !!mine && mine !== String(d.value ?? '');
    return { ...d, listing: d.value, value: mine || d.value, edited };
  });
  if (!Array.isArray(chosen)) return all.filter((d) => d.value !== null);
  return [...new Set(chosen)].map((k) => all.find((d) => d.key === k)).filter(Boolean);
}

/** What the page shows: a detail with nothing to say is left out. */
export const shownDetails = (p, chosen, own, f) => pickedDetails(p, chosen, own, f).filter((d) => d.value !== null);
