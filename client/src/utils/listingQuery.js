// The property search lives in the address bar: these turn it into filters,
// chips and API parameters. No React here.

export const MULTI = ['type', 'bhk', 'furnishing', 'amenities'];
const NOT_FILTERS = ['page', 'limit', 'sort', 'view', 'purpose'];

export const readList = (params, key) => (params.get(key) || '').split(',').filter(Boolean);

/** A new URLSearchParams with `patch` applied. Anything but paging and view
 *  starts again from the first page. */
export function withParams(params, patch) {
  const next = new URLSearchParams(params);
  for (const [k, v] of Object.entries(patch)) {
    if (v === '' || v === null || v === undefined) next.delete(k);
    else next.set(k, String(v));
  }
  if (!Object.keys(patch).every((k) => k === 'page' || k === 'view')) next.delete('page');
  return next;
}

export function toggleValue(params, key, value) {
  const current = readList(params, key);
  const v = String(value);
  return withParams(params, { [key]: (current.includes(v) ? current.filter((x) => x !== v) : [...current, v]).join(',') });
}

/** Every filter off; purpose, sort and view stay as chosen. */
export function clearFilters(params) {
  const next = new URLSearchParams();
  for (const k of ['purpose', 'sort', 'view']) if (params.get(k)) next.set(k, params.get(k));
  return next;
}

/** One removable chip per active value: { key, value, label }. */
export function activeChips(params, { money = String, title = String, types = {} } = {}) {
  const chips = [];
  for (const [key, raw] of params.entries()) {
    if (NOT_FILTERS.includes(key) || !raw) continue;
    for (const value of MULTI.includes(key) ? raw.split(',').filter(Boolean) : [raw]) {
      const label = {
        type: () => types[value] || title(value),
        bhk: () => (value === '5' ? '5+ BHK' : `${value} BHK`),
        minPrice: () => `From ${money(value)}`,
        maxPrice: () => `Up to ${money(value)}`,
        minArea: () => `From ${value} sq.ft`,
        maxArea: () => `Up to ${value} sq.ft`,
        q: () => `“${value}”`,
        verified: () => 'Verified only',
        hasTour: () => 'With 3D tour',
        facing: () => `${value} facing`,
        postedBy: () => `By ${title(value)}`,
      }[key];
      chips.push({ key, value, label: label ? label() : title(value) });
    }
  }
  return chips;
}

export function removeChip(params, chip) {
  return MULTI.includes(chip.key) ? toggleValue(params, chip.key, chip.value) : withParams(params, { [chip.key]: '' });
}

/** What the list endpoint is asked for. The view is a browser matter. */
export function apiParams(params, limit = 12) {
  const out = Object.fromEntries(params);
  delete out.view;
  return { ...out, limit };
}
