// A free Render instance sleeps after 15 quiet minutes, and the next visitor
// then waits 20 seconds or more for it to start. Render gives each service its
// own public address, so the server calls itself often enough to stay up.
// Does nothing elsewhere; KEEP_AWAKE=false switches it off.
function keepAwake({ url = process.env.RENDER_EXTERNAL_URL, minutes = 10 } = {}) {
  if (!url || process.env.KEEP_AWAKE === 'false') return null;
  const timer = setInterval(() => {
    fetch(`${url}/api/health`).catch((e) => console.warn(`[keep-awake] ${e.message}`));
  }, minutes * 60 * 1000);
  timer.unref();
  return timer;
}

module.exports = keepAwake;
