/** What the home page last received, so a returning visitor sees it at once
 *  while the fresh answer is on its way. Guests only: a signed-in visitor's
 *  lists carry their own shortlist marks. */
const PREFIX = 'rni_home:';
const DAY = 24 * 60 * 60 * 1000;

const guest = () => { try { return !localStorage.getItem('rni_token'); } catch { return false; } };

export function readHomeCache(key) {
  if (!guest()) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + key));
    return saved && Date.now() - saved.at < DAY ? saved.data : null;
  } catch {
    return null;
  }
}

export function writeHomeCache(key, data) {
  if (!guest()) return;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), data }));
  } catch { /* storage full or blocked: the page works without it */ }
}
