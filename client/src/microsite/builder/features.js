// The feature list of a microsite's Amenities section: what the dropdown offers
// and how the chosen list changes. All pure. (CONTENT_LENGTH is the About text.)

export const FEATURE_LIMIT = 40; // room for every listed amenity and some more
export const FEATURE_LENGTH = 60;
export const CONTENT_LENGTH = 3000;

/** Offered beside the amenities. Plain physical traits only: nothing that
 *  reads as a promise about title, approvals or returns. */
export const EXTRA_FEATURES = [
  'Corner Property', 'Gated Community', 'Vastu Compliant', 'Main Road Access', 'Borewell', 'Metro Water',
  'Compound Wall', 'Modular Kitchen', 'Balcony View', 'Natural Light', 'Cross Ventilation', 'Solar Power',
];

/** What is saved, made safe to show: trimmed, non-empty text, no repeats. */
export function cleanFeatures(value) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(value) ? value : []) {
    const text = typeof item === 'string' ? item.trim().slice(0, FEATURE_LENGTH) : '';
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
  }
  return out.slice(0, FEATURE_LIMIT);
}

/** Adds one or several features; the same list comes back if nothing is new. */
export function addFeatures(list, ...names) {
  const current = cleanFeatures(list);
  const next = cleanFeatures([...current, ...names]);
  return next.length === current.length ? current : next;
}

export const removeFeature = (list, index) => cleanFeatures(list).filter((_, i) => i !== index);

export function moveFeature(list, index, step) {
  const next = cleanFeatures(list);
  const to = index + step;
  if (index < 0 || index >= next.length || to < 0 || to >= next.length) return next;
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** What the Amenities section shows: the lister's own choice once there is one,
 *  otherwise whatever the listing states. */
export const shownAmenities = (amenities, chosen) => cleanFeatures(Array.isArray(chosen) ? chosen : amenities);

/** The dropdown's two groups, without what is already chosen. */
export function featureOptions(amenities, chosen, common = []) {
  const taken = new Set(cleanFeatures(chosen).map((f) => f.toLowerCase()));
  const free = (f) => !taken.has(f.toLowerCase());
  const listed = cleanFeatures(amenities);
  const own = new Set(listed.map((f) => f.toLowerCase()));
  return {
    listing: listed.filter(free),
    other: [...common, ...EXTRA_FEATURES].filter((f) => free(f) && !own.has(f.toLowerCase())),
  };
}
