// A copy of unsaved edits in this browser, so a closed tab or a dropped
// connection does not lose them. It is only a safety net: it never leaves this
// device, and storage can be unavailable — callers are told when it is.
const keyFor = (id) => `rni_microsite_draft_${id}`;
const storageOr = (storage) => storage || globalThis.localStorage;

export function writeBackup(id, payload, revision, storage) {
  try {
    storageOr(storage).setItem(keyFor(id), JSON.stringify({ revision, payload, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function clearBackup(id, storage) {
  try { storageOr(storage).removeItem(keyFor(id)); } catch { /* nothing to clear */ }
}

// key order differs between what the browser builds and what the server returns
const canonical = (v) => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
};

/** Unsaved edits worth offering back: a backup that differs from what the
 *  server holds. `outdated` means the page has since been saved elsewhere. */
export function findRecoverable(id, serverPayload, serverRevision, storage) {
  try {
    const found = JSON.parse(storageOr(storage).getItem(keyFor(id)) || 'null');
    if (!found?.payload?.sections?.length) return null;
    if (canonical(found.payload) === canonical(serverPayload)) { clearBackup(id, storage); return null; }
    return { payload: found.payload, at: found.at, outdated: found.revision !== serverRevision };
  } catch {
    return null;
  }
}
