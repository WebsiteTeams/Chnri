// Keeps the answers to the home page's public questions for a few seconds, so
// most visitors are not waiting on the database. Signed-in requests are never
// cached, and any change made through this server empties it.
const PATHS = new Set([
  '/api/stats/public', '/api/home/showcase', '/api/home/banners', '/api/public/bank-auctions',
  '/api/properties', '/api/properties/meta/cities', '/api/services', '/api/users',
]);
const MAX_ENTRIES = 200; // search strings are the visitor's own, so the size is capped

function publicCache(seconds) {
  const entries = new Map();
  let generation = 0;
  const forget = () => { generation += 1; entries.clear(); };

  return (req, res, next) => {
    if (!seconds) return next();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      // before and after: a read that runs alongside the change must not be kept
      forget();
      res.once('finish', forget);
      return next();
    }
    if (req.method !== 'GET' || req.headers.authorization || !PATHS.has(req.path)) return next();

    const key = req.originalUrl;
    const hit = entries.get(key);
    if (hit && hit.until > Date.now()) {
      res.setHeader('X-Cache', 'HIT');
      return res.json(hit.body);
    }
    const started = generation;
    const send = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode === 200 && started === generation) {
        if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value);
        entries.set(key, { body, until: Date.now() + seconds * 1000 });
      }
      return send(body);
    };
    return next();
  };
}

module.exports = publicCache;
