// What the mapping screens work out from a map: shape warnings, the pre-publish
// review, progress, the unit list's filters and recovery of unsaved shapes.
// All pure, so it runs under node:test.
import { getBounds, pointInPolygon, pointsEqual } from './geometry.js';

const EPS = 1e-9;
export const TINY_AREA = 1e-5; // of the whole image: a shape nobody could tap

/** Share of the image a polygon covers (0..1). */
export const polygonArea = (points = []) =>
  Math.abs(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0)) / 2;

const side = (a, b, c) => {
  const v = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return v > EPS ? 1 : v < -EPS ? -1 : 0;
};

/** True only for a proper crossing: touching ends and shared edges do not count,
 *  because neighbouring plots are expected to share their boundaries. */
export const segmentsCross = (a, b, c, d) =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

const edges = (points) => points.map((p, i) => [p, points[(i + 1) % points.length]]);

export function selfIntersects(points = []) {
  const e = edges(points);
  for (let i = 0; i < e.length; i++) {
    for (let j = i + 1; j < e.length; j++) {
      if (segmentsCross(...e[i], ...e[j])) return true;
    }
  }
  return false;
}

const edgeDistance = (p, points) => Math.min(...edges(points).map(([a, b]) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}));
const wellInside = (p, points) => pointInPolygon(p.x, p.y, points) && edgeDistance(p, points) > 0.002;

/** Do two shapes cover some of the same ground (not merely touch)? */
export function shapesOverlap(a, b) {
  const p = getBounds(a);
  const q = getBounds(b);
  if (p.minX >= q.maxX || q.minX >= p.maxX || p.minY >= q.maxY || q.minY >= p.maxY) return false;
  if (edges(a).some((x) => edges(b).some((y) => segmentsCross(...x, ...y)))) return true;
  // No outline crosses: look for ground inside both (one within the other, the
  // same outline twice, or two that share edges while covering each other).
  const x0 = Math.max(p.minX, q.minX);
  const y0 = Math.max(p.minY, q.minY);
  const w = Math.min(p.maxX, q.maxX) - x0;
  const h = Math.min(p.maxY, q.maxY) - y0;
  const GRID = 8;
  for (let i = 1; i < GRID; i++) {
    for (let j = 1; j < GRID; j++) {
      const point = { x: x0 + (w * i) / GRID, y: y0 + (h * j) / GRID };
      if (wellInside(point, a) && wellInside(point, b)) return true;
    }
  }
  return false;
}

const floorKey = (u) => String(u.floorId || '');

/** Geometry warnings. Overlaps are looked for only between shapes of one floor. */
export function shapeProblems(units = []) {
  const drawn = units.filter((u) => u.polygon?.length >= 3);
  const crossed = drawn.filter((u) => selfIntersects(u.polygon)).map((u) => u._id);
  const tiny = drawn.filter((u) => !crossed.includes(u._id) && polygonArea(u.polygon) < TINY_AREA).map((u) => u._id);
  const broken = units.filter((u) => !(u.polygon?.length >= 3)).map((u) => u._id);
  const overlaps = [];
  for (let i = 0; i < drawn.length; i++) {
    for (let j = i + 1; j < drawn.length; j++) {
      if (floorKey(drawn[i]) === floorKey(drawn[j]) && shapesOverlap(drawn[i].polygon, drawn[j].polygon)) {
        overlaps.push([drawn[i]._id, drawn[j]._id]);
      }
    }
  }
  return { crossed, tiny, broken, overlaps };
}

const blank = (v) => v === null || v === undefined || v === '';

/** What a buyer would miss on this unit. Nothing here is required to publish. */
export function missingDetails(unit, isApartment) {
  const out = [];
  if (blank(unit.area)) out.push('area');
  if (unit.priceType !== 'ON_REQUEST' && blank(unit.price)) out.push('price');
  if (blank(unit.facing)) out.push('facing');
  if (isApartment && blank(unit.bhk)) out.push('BHK');
  return out;
}

const names = (ids, units, limit = 4) => {
  const list = ids.slice(0, limit).map((id) => units.find((u) => u._id === id)?.propertyNumber || '?');
  return list.join(', ') + (ids.length > limit ? ` and ${ids.length - limit} more` : '');
};
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The review shown before publishing. Only `block` items stop it — the same
 *  things the server refuses; the rest are for the lister to judge. */
export function publishChecks({ project, floors = [], units = [], unsavedShapes = 0, unsavedDetails = 0 }) {
  const isApartment = project.type === 'APARTMENT';
  const noun = isApartment ? 'flat' : 'plot';
  const checks = [];
  const add = (key, level, label, detail = '') => checks.push({ key, level, label, detail });

  if (project.publishBlocked) add('approval', 'block', 'Waiting for property approval', project.publishBlocked);
  else add('approval', 'ok', 'Property is cleared for map publishing');

  if (project.layoutImage?.url || typeof project.layoutImage === 'string') add('image', 'ok', 'Layout image uploaded');
  else add('image', 'block', 'No layout image', 'Upload the image the map is drawn on.');

  if (isApartment) {
    if (!floors.length) add('floors', 'block', 'No floors added', 'Add at least one floor.');
    else {
      const empty = floors.filter((f) => !units.some((u) => String(u.floorId) === String(f._id)));
      if (empty.length) add('floors', 'warn', `${many(empty.length, 'floor')} with no flats`, empty.slice(0, 4).map((f) => f.floorName).join(', ') + (empty.length > 4 ? '…' : ''));
      else add('floors', 'ok', many(floors.length, 'floor'));
    }
  }

  if (!units.length) add('units', 'warn', `No ${noun}s mapped yet`, 'The published map would show the image only.');
  else add('units', 'ok', `${many(units.length, noun)} mapped`);

  const thin = units.filter((u) => missingDetails(u, isApartment).length);
  if (thin.length) add('details', 'warn', `${many(thin.length, noun)} with missing details`, names(thin.map((u) => u._id), units));
  else if (units.length) add('details', 'ok', `Every ${noun} has area, price and facing`);

  const { crossed, tiny, broken, overlaps } = shapeProblems(units);
  const invalid = [...broken, ...crossed, ...tiny];
  if (invalid.length) add('shapes', 'warn', `${many(invalid.length, 'shape')} look invalid`, `Crossed or very small outline: ${names(invalid, units)}`);
  if (overlaps.length) {
    add('overlap', 'warn', `${many(overlaps.length, 'pair')} of shapes overlap`,
      overlaps.slice(0, 3).map(([a, b]) => `${names([a], units)} / ${names([b], units)}`).join(', ') + (overlaps.length > 3 ? '…' : ''));
  }
  if (units.length && !invalid.length && !overlaps.length) add('shapes', 'ok', 'No overlapping or crossed shapes found');

  if (unsavedShapes) add('unsaved-shapes', 'warn', `${many(unsavedShapes, 'new shape')} not saved`, 'Shapes without saved details are not published.');
  if (unsavedDetails) add('unsaved-details', 'warn', `${many(unsavedDetails, noun)} with unsaved detail edits`, 'Save them first, or the old details are published.');

  const blockers = checks.filter((c) => c.level === 'block');
  return { checks, blockers, warnings: checks.filter((c) => c.level === 'warn'), eligible: !blockers.length };
}

export function mappingStatus(project, unitCount) {
  if (!project.layoutImage) return 'Not started';
  if (project.publishStatus === 'PUBLISHED') return project.hasUnpublishedChanges ? 'Published, changes pending' : 'Published';
  return unitCount ? 'Draft in progress' : 'Ready to draw';
}

/** The guided steps and which are finished. */
export function progressSteps({ project, floors = [], units = [] }) {
  const isApartment = project.type === 'APARTMENT';
  const complete = units.filter((u) => !missingDetails(u, isApartment).length).length;
  const steps = [
    { key: 'image', label: 'Upload layout', done: Boolean(project.layoutImage) },
    isApartment && { key: 'floors', label: 'Add floors', done: floors.length > 0 },
    { key: 'draw', label: isApartment ? 'Draw flats' : 'Draw plots', done: units.length > 0 },
    { key: 'details', label: 'Unit details', done: units.length > 0 && complete === units.length, note: units.length ? `${complete} of ${units.length}` : '' },
    { key: 'publish', label: 'Preview and publish', done: project.publishStatus === 'PUBLISHED' && !project.hasUnpublishedChanges },
  ].filter(Boolean);
  const done = steps.filter((s) => s.done).length;
  return { steps, percent: Math.round((done / steps.length) * 100), next: steps.find((s) => !s.done) || null };
}

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function filterUnits(units, { search = '', floorId = '', status = '', sort = 'number' } = {}) {
  const q = search.trim().toLowerCase();
  const found = units.filter((u) =>
    (!floorId || String(u.floorId) === String(floorId))
    && (!status || u.status === status)
    && (!q || `${u.propertyNumber || ''} ${u.name || ''} ${u.bhk || ''} ${u.facing || ''}`.toLowerCase().includes(q)));
  const byNumber = (a, b) => natural.compare(a.propertyNumber || '', b.propertyNumber || '');
  return [...found].sort(sort === 'number-desc' ? (a, b) => byNumber(b, a)
    : sort === 'status' ? (a, b) => natural.compare(a.status || '', b.status || '') || byNumber(a, b)
      : byNumber);
}

/* ------------------------------------------- recovery of unsaved shapes */
export const recoveryKey = (mapId, floorId) => `rni.mapping.unsaved.${mapId}.${floorId || 'land'}`;

/** Only outlines and the defaults a new shape starts with — no typed details. */
export function packRecovery({ items, saved, dirtyIds, newItemIds }, at = Date.now()) {
  if (!dirtyIds.length && !newItemIds.length) return null;
  return {
    at,
    moved: items.filter((i) => dirtyIds.includes(i._id)).map((i) => ({ id: i._id, polygon: i.polygon, base: saved[i._id] })),
    added: items.filter((i) => newItemIds.includes(i._id)),
  };
}

const goodPolygon = (p) => Array.isArray(p) && p.length >= 3 && p.every((v) => Number.isFinite(v?.x) && Number.isFinite(v?.y));

/** What of a stored copy still applies to what the server has now. A moved shape
 *  is restored only if the saved outline has not changed since. */
export function readRecovery(stored, serverItems) {
  const byId = new Map(serverItems.map((i) => [i._id, i]));
  const moved = (Array.isArray(stored?.moved) ? stored.moved : []).filter((m) => {
    const now = byId.get(m?.id);
    return now && goodPolygon(m.polygon) && goodPolygon(m.base) && pointsEqual(now.polygon, m.base) && !pointsEqual(now.polygon, m.polygon);
  });
  const added = (Array.isArray(stored?.added) ? stored.added : [])
    .filter((i) => i?.isNew && String(i._id).startsWith('new-') && goodPolygon(i.polygon));
  return moved.length || added.length ? { at: stored.at, moved, added } : null;
}
