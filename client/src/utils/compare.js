// The listings a visitor has put side by side. Only ids are kept: the details
// are fetched when compared, so a listing that is no longer public drops out.
export const COMPARE_LIMIT = 4;
const KEY = 'rni_compare';
const listeners = new Set();

const store = () => (typeof localStorage === 'undefined' ? null : localStorage);

export function readCompare() {
  try {
    const list = JSON.parse(store()?.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => x && x.id).slice(0, COMPARE_LIMIT) : [];
  } catch { return []; }
}

function write(list) {
  try { store()?.setItem(KEY, JSON.stringify(list)); } catch { /* private mode: lasts for this page */ }
  listeners.forEach((fn) => fn(list));
}

/** Adds or removes a listing. Returns { list, full } — full: it was not added. */
export function toggleCompare(item) {
  const list = readCompare();
  if (list.some((x) => x.id === item.id)) {
    const next = list.filter((x) => x.id !== item.id);
    write(next);
    return { list: next, full: false };
  }
  if (list.length >= COMPARE_LIMIT) return { list, full: true };
  const next = [...list, { id: item.id, title: item.title, cover_image: item.cover_image }];
  write(next);
  return { list: next, full: false };
}

export const clearCompare = () => write([]);

export function subscribeCompare(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
