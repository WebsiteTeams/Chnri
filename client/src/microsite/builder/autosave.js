// Debounced saving with one request in flight at a time, so an older save can
// never land on top of a newer one. States:
//   saved    the server has everything
//   dirty    edits waiting for the pause that triggers a save
//   saving   a request is running
//   error    the last save failed; a network or server failure is retried
//   conflict someone else saved first — nothing more is sent
export function createAutosave({ save, revision, delay = 1500, retryDelays = [3000, 10000, 30000], onState = () => {} }) {
  let current = revision;
  let latest = null;
  let edits = 0; // edits made
  let saved = 0; // edits the server has
  let state = 'saved';
  let message = '';
  let timer = null;
  let running = null;
  let failures = 0;
  let disposed = false;

  const set = (next, text = '') => {
    state = next; message = text;
    if (!disposed) onState({ state, message, revision: current });
  };
  const cancel = () => { clearTimeout(timer); timer = null; };
  const schedule = (ms) => {
    cancel();
    if (!disposed) timer = setTimeout(() => { run().catch(() => { /* reported through onState */ }); }, ms);
  };

  function run() {
    if (running) return running;
    if (state === 'conflict' || edits === saved) return Promise.resolve();
    cancel();
    const sending = edits;
    set('saving');
    running = Promise.resolve()
      .then(() => save(latest, current))
      .then((result) => {
        current = result.revision;
        saved = sending;
        failures = 0;
        running = null;
        if (edits === saved) set('saved');
        else { set('dirty'); schedule(delay); } // edited while the request ran
      })
      .catch((error) => {
        running = null;
        const status = error?.response?.status;
        const text = error?.response?.data?.message || 'Could not reach the server';
        if (status === 409) set('conflict', text);
        else {
          set('error', text);
          // a rejected value will be rejected again; wait for the next edit
          if (!status || status >= 500) {
            schedule(retryDelays[Math.min(failures, retryDelays.length - 1)]);
            failures += 1;
          }
        }
        throw error;
      });
    return running;
  }

  return {
    change(doc) {
      latest = doc;
      edits += 1;
      if (state === 'conflict') return;
      if (!running) set('dirty');
      schedule(delay);
    },
    /** Saves everything now; rejects if that is not possible. */
    async flush() {
      while (edits !== saved) {
        if (state === 'conflict') throw Object.assign(new Error(message), { response: { status: 409, data: { message } } });
        await run();
      }
    },
    isDirty: () => edits !== saved,
    getRevision: () => current,
    setRevision(next) { current = next; },
    dispose() { disposed = true; cancel(); },
  };
}
