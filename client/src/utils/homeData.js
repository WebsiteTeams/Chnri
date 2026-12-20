/** The hero counters, or null when the server's answer is not usable: a counter
 *  is never shown as "undefined", "NaN" or a made-up zero. */
export function heroCounters(stats) {
  const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
  if (!stats) return null;
  const { properties, projects, agents, builders, cities } = stats;
  const partners = num(agents) === null || num(builders) === null ? null : agents + builders;
  const list = [
    { label: 'Live listings', value: num(properties), suffix: '+' },
    { label: 'New projects', value: num(projects), suffix: '+' },
    { label: 'Verified partners', value: partners, suffix: '+' },
    { label: 'Cities covered', value: num(cities), suffix: '' },
  ].filter((c) => c.value !== null);
  return list.length ? list : null;
}

/** `list` without the entries already shown higher up the page. A shelf that
 *  would be left with fewer than `min` entries keeps its own list instead, so a
 *  small catalogue does not empty a section. */
export function withoutShown(list, shown, min = 3) {
  if (!list?.length || !shown?.length) return list || [];
  const seen = new Set(shown.map((x) => x.id));
  const rest = list.filter((x) => !seen.has(x.id));
  return rest.length >= Math.min(min, list.length) ? rest : list;
}
