// Changes to the page layout. Each returns a NEW list and never mutates, so
// React and the autosave see a change. The server re-checks everything; these
// only keep the editor from offering what the server would refuse.
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, '0')).join('');
export const newId = () => `s-${rand()}`;
const clone = (v) => JSON.parse(JSON.stringify(v));

export const find = (sections, id) => sections.find((s) => s.id === id);

export function toggle(sections, id, catalog) {
  const s = find(sections, id);
  if (!s || catalog.byType[s.type].mandatory) return sections;
  return sections.map((x) => (x.id === id ? { ...x, enabled: !x.enabled } : x));
}

export function move(sections, id, to) {
  const from = sections.findIndex((s) => s.id === id);
  if (from < 0 || to < 0 || to >= sections.length || from === to) return sections;
  const next = [...sections];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function duplicate(sections, id, catalog) {
  const at = sections.findIndex((s) => s.id === id);
  const s = sections[at];
  if (!s || !catalog.byType[s.type].repeatable) return { sections, id: null };
  const copy = { ...clone(s), id: newId(), enabled: true };
  const next = [...sections]; next.splice(at + 1, 0, copy);
  return { sections: next, id: copy.id };
}

export function remove(sections, id, catalog) {
  const s = find(sections, id);
  if (!s || catalog.byType[s.type].mandatory) return sections;
  return sections.filter((x) => x.id !== id);
}

/** Adds a section after `afterId` (or at the end, before the closing sections). */
export function add(sections, type, catalog, afterId) {
  const def = catalog.byType[type];
  if (!def || (!def.repeatable && sections.some((s) => s.type === type))) return { sections, id: null };
  const section = { id: newId(), type, enabled: true, ...clone(catalog.defaults[type]) };
  let at = afterId ? sections.findIndex((s) => s.id === afterId) + 1 : sections.findIndex((s) => s.type === 'risk');
  if (at <= 0) at = sections.length;
  const next = [...sections]; next.splice(at, 0, section);
  return { sections: next, id: section.id };
}

export const reset = (sections, id, catalog) => sections.map((s) => (s.id === id ? { ...s, ...clone(catalog.defaults[s.type]) } : s));
export const patchContent = (sections, id, content) => sections.map((s) => (s.id === id ? { ...s, content: { ...s.content, ...content } } : s));
export const patchSettings = (sections, id, settings) => sections.map((s) => (s.id === id ? { ...s, settings: { ...s.settings, ...settings } } : s));

/** Index the catalog by type for quick lookups. */
export function prepareCatalog(raw) {
  return { ...raw, byType: Object.fromEntries(raw.sections.map((s) => [s.type, s])) };
}

/** Style presets for any section. They change look only (never layout choice or wording), so swapping loses nothing. */
export const PRESETS = [
  { key: 'plain', label: 'Plain', settings: { spacing: 'normal', background: 'default', align: 'left' } },
  { key: 'tinted', label: 'Soft tint', settings: { spacing: 'normal', background: 'tint', align: 'left' } },
  { key: 'spotlight', label: 'Spotlight', settings: { spacing: 'spacious', background: 'dark', align: 'left' } },
  { key: 'centred', label: 'Centred', settings: { spacing: 'normal', background: 'default', align: 'center' } },
  { key: 'tight', label: 'Tight', settings: { spacing: 'compact', background: 'default', align: 'left' } },
];

/**
 * What would look empty or unhelpful to a visitor. Advice only: the page can still be saved.
 * `ctx` = { images, documents, preview } from the builder.
 */
export function pageChecks(sections, ctx) {
  const out = [];
  const on = sections.filter((s) => s.enabled);
  const warn = (s, text) => out.push({ level: 'warn', id: s.id, text });
  const info = (s, text) => out.push({ level: 'info', id: s.id, text });
  for (const s of on) {
    const c = s.content;
    if (s.type === 'hero' && ctx.images.length === 0) warn(s, 'Hero: your listing has no pictures, so the banner will be a plain colour. Add pictures to the opportunity.');
    if (s.type === 'hero' && !c.headline) info(s, 'Hero: no headline set, so your listing title is used.');
    if (s.type === 'gallery' && ctx.images.length === 0 && !(ctx.preview.videos || []).length) warn(s, 'Gallery: nothing to show yet. Add pictures to the opportunity, or switch the gallery off.');
    if (s.type === 'gallery' && c.images.length === 1) info(s, 'Gallery: only one picture is chosen.');
    if (s.type === 'documents' && ctx.documents.length === 0) warn(s, 'Documents: you have not uploaded any documents. Investors will see a short note instead.');
    if (s.type === 'faq' && !c.groups.some((g) => g.items.length)) warn(s, 'Questions: the section has no questions yet. Add some or use the suggested ones.');
    if (s.type === 'timeline' && c.items.length === 0) info(s, 'Timeline: only the project status and expected completion show. Add milestones if you want more.');
    if (s.type === 'provider' && !c.bio && !ctx.preview.providerDetails) info(s, 'About you: add a few lines so investors know who they are dealing with.');
    if (s.type === 'location' && !c.description && c.nearby.length === 0) info(s, 'Location: add nearby places to help investors place the project.');
    if (s.type === 'projectOverview' && c.blocks.length === 0) info(s, 'Project overview: your listing description is used. Add your own text blocks for more control.');
  }
  return out;
}
