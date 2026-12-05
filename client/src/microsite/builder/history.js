// Undo / redo as a list of whole-document snapshots. Documents are never
// mutated, so unchanged sections are shared between snapshots and a step costs
// little; the list is capped all the same.
export const HISTORY_LIMIT = 50;
const MERGE_MS = 900;

export const createHistory = (present) => ({ past: [], present, future: [], lastKey: null, lastAt: 0 });

/** Records `next`. Edits sharing a `key` in quick succession (typing in one
 *  field, dragging one slider) become a single step. */
export function record(history, next, { key = null, now = Date.now() } = {}) {
  if (next === history.present) return history;
  const merge = key !== null && key === history.lastKey && now - history.lastAt < MERGE_MS && history.past.length > 0;
  return {
    past: merge ? history.past : [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    lastKey: key,
    lastAt: now,
  };
}

export const canUndo = (h) => h.past.length > 0;
export const canRedo = (h) => h.future.length > 0;

export function undo(h) {
  if (!canUndo(h)) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], lastKey: null, lastAt: 0 };
}

export function redo(h) {
  if (!canRedo(h)) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), lastKey: null, lastAt: 0 };
}
