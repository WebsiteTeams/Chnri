// The builder's document — { sections, theme, navbar } — and the operations on
// it. Every operation returns a new document and leaves the old one alone.
let counter = 0;
export const newLocalId = () => `local-${Date.now().toString(36)}-${++counter}`;

const clone = (value) => JSON.parse(JSON.stringify(value ?? {}));

const toLocalSection = (s) => ({
  _localId: newLocalId(),
  sectionType: s.sectionType,
  isVisible: s.isVisible !== false,
  sectionData: clone(s.sectionData),
  settings: clone(s.settings),
});

export const fromServer = ({ microsite, sections }) => ({
  sections: sections.map(toLocalSection),
  theme: clone(microsite.theme),
  navbar: clone(microsite.navbar),
});

export const fromPayload = (payload) => fromServer({ microsite: payload, sections: payload.sections });

/** A download row still being typed (no name or web link yet) stays in the
 *  editor only: the server refuses it, which would hold up the whole save. */
const complete = (f) => String(f?.label || '').trim() && /^https?:\/\//i.test(String(f?.url || '').trim());
const savedData = (s) => {
  const data = s.sectionData || {};
  if (s.sectionType !== 'brochureCta' || !Array.isArray(data.files)) return data;
  return { ...data, files: data.files.filter(complete) };
};

/** What is saved: the document without the builder's own ids. */
export const toPayload = (doc) => ({
  sections: doc.sections.map((s, i) => ({
    sectionType: s.sectionType,
    sectionOrder: i,
    isVisible: s.isVisible !== false,
    sectionData: savedData(s),
    settings: s.settings || {},
  })),
  theme: doc.theme,
  navbar: doc.navbar,
});

const mapSection = (doc, id, change) => ({ ...doc, sections: doc.sections.map((s) => (s._localId === id ? change(s) : s)) });

export const patchData = (doc, id, patch) => mapSection(doc, id, (s) => ({ ...s, sectionData: { ...s.sectionData, ...patch } }));
export const patchSettings = (doc, id, patch) => mapSection(doc, id, (s) => ({ ...s, settings: { ...s.settings, ...patch } }));
export const toggleVisible = (doc, id) => mapSection(doc, id, (s) => ({ ...s, isVisible: s.isVisible === false }));

export const addSection = (doc, sectionType, sectionData, id = newLocalId()) => ({
  ...doc,
  sections: [...doc.sections, { _localId: id, sectionType, isVisible: true, sectionData, settings: {} }],
});

/** A microsite always keeps at least one section. */
export const removeSection = (doc, id) => (doc.sections.length <= 1
  ? doc
  : { ...doc, sections: doc.sections.filter((s) => s._localId !== id) });

/** A copy placed right after the original, sharing nothing with it. */
export function duplicateSection(doc, id, copyId = newLocalId()) {
  const at = doc.sections.findIndex((s) => s._localId === id);
  if (at < 0) return doc;
  const original = doc.sections[at];
  const copy = { ...original, _localId: copyId, sectionData: clone(original.sectionData), settings: clone(original.settings) };
  return { ...doc, sections: [...doc.sections.slice(0, at + 1), copy, ...doc.sections.slice(at + 1)] };
}

export function moveSection(doc, fromId, toId) {
  const from = doc.sections.findIndex((s) => s._localId === fromId);
  const to = doc.sections.findIndex((s) => s._localId === toId);
  if (from < 0 || to < 0 || from === to) return doc;
  const sections = [...doc.sections];
  const [moved] = sections.splice(from, 1);
  sections.splice(to, 0, moved);
  return { ...doc, sections };
}

// settings that name this section's own pictures are content, not style
const CONTENT_SETTINGS = ['images', 'backgroundImage'];
const SHARED_STYLE = ['tone'];

export function copyStyle(section) {
  const settings = clone(section.settings);
  for (const key of CONTENT_SETTINGS) delete settings[key];
  return { sectionType: section.sectionType, settings };
}

/** The same type takes the whole style; another type only what all share. */
export function pasteStyle(doc, id, style) {
  return mapSection(doc, id, (s) => {
    const same = s.sectionType === style.sectionType;
    const incoming = Object.fromEntries(Object.entries(style.settings).filter(([k]) => same || SHARED_STYLE.includes(k)));
    return { ...s, settings: { ...s.settings, ...clone(incoming) } };
  });
}

export const patchTheme = (doc, patch) => ({ ...doc, theme: { ...doc.theme, ...patch } });
export const patchNavbar = (doc, patch) => ({ ...doc, navbar: { ...doc.navbar, ...patch } });
