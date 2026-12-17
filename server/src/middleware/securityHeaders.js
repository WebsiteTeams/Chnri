const helmet = require('helmet');

/**
 * Response headers for the API.
 *
 * Everything this server sends is JSON, an image, or a tiny page for link
 * previews (property.routes /share), so the page policy can be "nothing may load
 * and nothing may frame this". Images are shared with the website on another
 * origin, hence Cross-Origin-Resource-Policy: cross-origin.
 *
 * The /embed/* pages (embeddable plot maps) are part of the WEBSITE, not this
 * API; their framing rules live in client/vercel.json and client/public/.htaccess.
 *
 * Strict-Transport-Security only in production: elsewhere the site is plain http.
 */
const production = () => process.env.NODE_ENV === 'production';

const permissionsPolicy = (_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  next();
};

const base = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] },
  },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'no-referrer' },
  frameguard: { action: 'deny' },
  hsts: false, // switched on below, per request, in production only
});

const hsts = helmet.hsts({ maxAge: 15552000, includeSubDomains: true });

function securityHeaders(req, res, next) {
  base(req, res, (err) => {
    if (err) return next(err);
    res.removeHeader('X-Powered-By');
    if (production()) return hsts(req, res, (e) => (e ? next(e) : permissionsPolicy(req, res, next)));
    return permissionsPolicy(req, res, next);
  });
}

module.exports = securityHeaders;
