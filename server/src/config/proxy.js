/**
 * How many reverse proxies sit between the internet and this process — the
 * value given to Express's "trust proxy".
 *
 * It decides which entry of X-Forwarded-For becomes req.ip, and req.ip is what
 * the sign-in limits count against. Too low and every visitor appears to come
 * from the proxy's address (one person's failures block everyone); too high —
 * or "true" — and a client can invent its own address in the header and never
 * be limited. So it is always an exact hop count, never "trust everything".
 *
 *   TRUST_PROXY unset → 1 (one proxy in front, as on a typical PaaS)
 *   TRUST_PROXY=0     → no proxy: use the socket address, ignore the header
 *   TRUST_PROXY=2     → e.g. a CDN in front of the platform's own proxy
 *
 * After deploying, an admin can check the result at GET /api/admin/client-ip:
 * it must show the address the request really came from.
 */
function trustProxyHops(raw = process.env.TRUST_PROXY) {
  if (raw === undefined || raw === '') return 1;
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 0 || hops > 5) {
    throw new Error('TRUST_PROXY must be a whole number of proxy hops from 0 to 5 (it cannot be "true").');
  }
  return hops;
}

module.exports = { trustProxyHops };
