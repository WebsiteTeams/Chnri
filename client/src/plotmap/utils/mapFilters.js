// Buyer-side filters for the public map. Pure, so it runs under node:test.
// Nothing here invents data: a unit with no price or area simply does not
// match a price or area filter.

export const EMPTY_FILTERS = { number: '', priceMin: '', priceMax: '', areaMin: '', areaMax: '', facing: '', type: '' };

const SQFT_PER = { 'sq.ft': 1, cent: 435.6, ground: 2400, acre: 43560, 'sq.m': 10.7639 };

/** Area in square feet, or null when it is missing or the unit is unknown. */
export function areaSqft(unit) {
  const n = Number(unit.area);
  const f = SQFT_PER[unit.areaUnit || 'sq.ft'];
  return Number.isFinite(n) && n > 0 && f ? n * f : null;
}

/** Total price as listed or derived from the rate and area; null when it cannot be worked out. */
export function totalPrice(unit) {
  const p = Number(unit.price);
  if (unit.price === null || unit.price === undefined || unit.price === '' || !Number.isFinite(p) || p < 0) return null;
  const type = unit.priceType || 'TOTAL';
  if (type === 'TOTAL') return p;
  if (type === 'ON_REQUEST') return null;
  const sqft = areaSqft(unit);
  if (!sqft) return null;
  if (type === 'PER_SQFT') return p * sqft;
  if (type === 'PER_CENT') return p * (sqft / SQFT_PER.cent);
  if (type === 'PER_SQM') return p * (sqft / SQFT_PER['sq.m']);
  return null;
}

/** The "type" a buyer filters on: BHK for flats, flat type, else the unit kind. */
export const unitKind = (u) => u.bhk || u.flatType || (u.type === 'PLOT' ? 'Plot' : '');

export function filterOptions(units = []) {
  const uniq = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));
  return { facings: uniq(units.map((u) => u.facing)), kinds: uniq(units.map(unitKind)) };
}

const num = (v) => (v === '' || v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export const activeFilterCount = (f = EMPTY_FILTERS) => Object.values({ ...EMPTY_FILTERS, ...f }).filter((v) => String(v).trim() !== '').length;

export function matchesFilters(unit, filters = EMPTY_FILTERS) {
  const f = { ...EMPTY_FILTERS, ...filters };
  const q = String(f.number).trim().toLowerCase();
  if (q && !String(unit.propertyNumber || '').toLowerCase().includes(q)) return false;
  if (f.facing && String(unit.facing || '').toLowerCase() !== f.facing.toLowerCase()) return false;
  if (f.type && unitKind(unit) !== f.type) return false;

  const [pMin, pMax, aMin, aMax] = [num(f.priceMin), num(f.priceMax), num(f.areaMin), num(f.areaMax)];
  if (pMin !== null || pMax !== null) {
    const p = totalPrice(unit);
    if (p === null || (pMin !== null && p < pMin) || (pMax !== null && p > pMax)) return false;
  }
  if (aMin !== null || aMax !== null) {
    const a = areaSqft(unit);
    if (a === null || (aMin !== null && a < aMin) || (aMax !== null && a > aMax)) return false;
  }
  return true;
}

/** Ids of the units that match; with no filter set, every unit does. */
export const matchingIds = (units, filters) => new Set(units.filter((u) => matchesFilters(u, filters)).map((u) => u._id));

/* ------------------------------------------------ rectangle / circle shapes */
// Shapes are stored as polygons whatever tool drew them, so saved data, the
// server's validation and the published snapshots need no new shape type.

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/** Corners of the box dragged from a to b (normalized points), or null if too small. */
export function rectPolygon(a, b, min = 0.002) {
  const x0 = clamp01(Math.min(a.x, b.x)); const x1 = clamp01(Math.max(a.x, b.x));
  const y0 = clamp01(Math.min(a.y, b.y)); const y1 = clamp01(Math.max(a.y, b.y));
  if (x1 - x0 < min || y1 - y0 < min) return null;
  return [{ x: r6(x0), y: r6(y0) }, { x: r6(x1), y: r6(y0) }, { x: r6(x1), y: r6(y1) }, { x: r6(x0), y: r6(y1) }];
}

/** Circle dragged from its centre to a point on its edge, as a polygon. `ratio` is
 *  image width / height, so the circle looks round on a non-square image. */
export function circlePolygon(center, edge, ratio = 1, steps = 32, min = 0.002) {
  const dx = (edge.x - center.x) * ratio;
  const dy = edge.y - center.y;
  const r = Math.hypot(dx, dy);
  if (r < min) return null;
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    pts.push({ x: r6(clamp01(center.x + (Math.cos(t) * r) / ratio)), y: r6(clamp01(center.y + Math.sin(t) * r)) });
  }
  return pts;
}
