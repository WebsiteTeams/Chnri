require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { ZodError } = require('zod');
const { HttpError } = require('./utils/helpers');
const { getJwtSecret } = require('./config/secrets');
const { trustProxyHops } = require('./config/proxy');
const { originAllowed, warnIfUnconfigured } = require('./config/origins');
const securityHeaders = require('./middleware/securityHeaders');
const publicCache = require('./middleware/publicCache');

// Checked while the app is being built, so a production server with a missing
// or weak JWT_SECRET stops here instead of starting up and serving requests.
getJwtSecret();

const app = express();

// Render (and most PaaS hosts) terminate TLS at a proxy in front of us, so the
// request that reaches Express is always plain HTTP even when the site is
// https. Without this, req.protocol reports "http" and any URL we build from
// it (e.g. uploaded image URLs) gets blocked by the browser as mixed content
// on the https page.
// …and req.ip is what the sign-in limits count against, so the number of
// proxies trusted is exact and configurable (config/proxy.js) — never "all".
app.set('trust proxy', trustProxyHops());
app.disable('x-powered-by');
warnIfUnconfigured();
// first, so that even a refused request carries the headers
app.use(securityHeaders);

// A browser page on any other site is refused outright — a plain 403, before
// any route runs — rather than surfacing as a server error.
app.use((req, res, next) => {
  if (originAllowed(req.headers.origin)) return next();
  if (process.env.NODE_ENV !== 'test') console.warn(`→ CORS blocked: ${req.headers.origin}`);
  res.status(403).json({ message: 'This origin is not allowed to call the API' });
});
app.use(cors({
  origin: (origin, cb) => cb(null, originAllowed(origin)),
  credentials: true,
  exposedHeaders: ['Retry-After'], // so the sign-in page can show how long to wait
}));
// reads its own, smaller body, after checking who is calling
app.use('/api/webhooks/superfone', require('./routes/superfone-webhook.routes'));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
// off under test, where records are also changed directly in the database
app.use(publicCache(process.env.NODE_ENV === 'test' ? 0 : Number(process.env.PUBLIC_CACHE_SECONDS ?? 60)));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

// Query-string values are only ever plain text in this API. Express parses
// `?city[$ne]=x` into an object, which would otherwise reach a Mongo filter as
// an operator (or crash code expecting a string) — so anything else is dropped.
app.use((req, _res, next) => {
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value !== 'string') delete req.query[key];
  }
  next();
});

// Uploaded files are images only; nosniff stops a browser from ever treating
// one as a page or script whatever its bytes look like.
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), {
  setHeaders: (res, filePath) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // express.static's type table predates AVIF and would send it as
    // application/octet-stream — which, with nosniff, a browser refuses to show.
    if (filePath.endsWith('.avif')) res.setHeader('Content-Type', 'image/avif');
  },
}));
// images uploaded since files moved into the database
app.use('/uploads', require('./routes/images.routes'));

// A coarse flood guard for registration and password changes (per instance,
// in memory). The session check (GET /auth/me) runs on every page load, so it
// is not counted. Sign-in has its own precise, shared limiter — failed attempts
// per address and per account, kept in MongoDB (services/loginThrottle.js).
// It is deliberately NOT applied here, so that one never masks the other.
app.use('/api/auth', rateLimit({
  windowMs: 15 * 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false,
  skip: (req) => req.method === 'GET' || req.path === '/login',
}));

app.get('/api/health', async (_req, res) => {
  try {
    const mongoose = require('mongoose');
    const state = mongoose.connection.readyState;
    res.json({ status: state === 1 ? 'ok' : 'degraded', db: state === 1 ? 'connected' : 'unreachable' });
  } catch (e) {
    res.status(503).json({ status: 'degraded', db: 'unreachable', error: e.message });
  }
});

app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/property-imports', require('./routes/property-import.routes'));
app.use('/api/properties', require('./routes/property-documents.routes'));
app.use('/api/properties', require('./routes/property-units.routes'));
app.use('/api/properties', require('./routes/property.routes'));
app.use('/api/microsites', require('./routes/microsite.routes'));
app.use('/api/plot-maps', require('./routes/plotmap.routes'));
app.use('/api/projects', require('./routes/project.routes'));
app.use('/api/services', require('./routes/service.routes'));
app.use('/api/jobs', require('./routes/jobs.routes'));
app.use('/api/leads', require('./routes/lead.routes'));
app.use('/api/users', require('./routes/user.routes'));
app.use('/api/onboarding', require('./routes/onboarding.routes'));
app.use('/api/agent', require('./routes/agent.routes'));
app.use('/api/builder', require('./routes/builder.routes'));
app.use('/api/faira', require('./routes/faira.routes'));
app.use('/api/service-provider', require('./routes/service-provider.routes'));
app.use('/api/service-providers', require('./routes/service-providers.routes'));
app.use('/api/service-categories', require('./routes/service-categories.routes'));
app.use('/api/service-verification', require('./routes/service-verification.routes'));
app.use('/api/service-enquiries', require('./routes/service-enquiries.routes'));
app.use('/api/professional-services', require('./routes/professional-services.routes'));
app.use('/api/home-services', require('./routes/home-services.routes'));
app.use('/api/service-bookings', require('./routes/service-bookings.routes'));
app.use('/api/service-reviews', require('./routes/service-reviews.routes'));
app.use('/api/admin/properties', require('./routes/admin-properties.routes'));
app.use('/api/admin/jobs', require('./routes/admin-jobs.routes'));
app.use('/api/admin/faira', require('./routes/admin-faira.routes'));
app.use('/api/admin/video-studio', require('./routes/admin-video-studio.routes'));
app.use('/api/admin/investments', require('./routes/admin-investment.routes'));
app.use('/api/admin/community', require('./routes/admin-community.routes'));
app.use('/api/admin/services/reports', require('./routes/admin-service-reports.routes'));
app.use('/api/admin', require('./routes/admin.routes'));
app.use('/api/stats', require('./routes/stats.routes'));
app.use('/api/home', require('./routes/home.routes'));
app.use('/api/seo', require('./routes/seo.routes'));
app.use('/api/bank-auction-imports', require('./routes/bank-auction-import.routes'));
app.use('/api/video-studio', require('./routes/video-studio.routes'));
app.use('/api/bank-auctions', require('./routes/bank-auction.routes'));
app.use('/api/public/bank-auctions', require('./routes/public-bank-auction.routes'));
app.use('/api/bots', require('./routes/bot.routes'));
app.use('/api/upload', require('./routes/upload.routes'));
app.use('/api/rentals', require('./routes/rental.routes'));
app.use('/api/telecalling', require('./routes/telecalling.routes'));
app.use('/api/community', require('./routes/community.routes'));
app.use('/api/investments/complaints', require('./routes/investment-complaint.routes'));
app.use('/api/investments/updates', require('./routes/investment-update.routes'));
app.use('/api/investments/dashboard', require('./routes/investment-dashboard.routes'));
app.use('/api/investments/referrals', require('./routes/investment-referral.routes'));
app.use('/api/investments/agreements', require('./routes/investment-agreement.routes'));
app.use('/api/investments/enquiries', require('./routes/investment-enquiry.routes'));
app.use('/api/investments/microsites', require('./routes/investment-microsite.routes'));
app.use('/api/investments/opportunities', require('./routes/investment-opportunity.routes'));
app.use('/api/investments', require('./routes/investment.routes'));

app.use((_req, res) => res.status(404).json({ message: 'Route not found' }));

app.use((err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const fields = {};
    for (const issue of err.issues) fields[issue.path.join('.')] = issue.message;
    return res.status(422).json({ message: err.issues[0]?.message || 'Please check the form', fields });
  }
  // a rule that looks at several fields at once names the field it is about (services/jobs.js)
  if (err instanceof HttpError && err.fields) return res.status(err.status).json({ message: err.message, fields: err.fields });
  // A malformed id in a URL or body ("/leads/abc") is the caller's mistake, not ours.
  if (err.name === 'CastError') return res.status(404).json({ message: 'Not found' });
  if (err.name === 'MulterError') {
    const tooLarge = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({ message: tooLarge ? 'That file is too large' : err.message });
  }
  const status = err.status || 500;
  if (status >= 500 && !(err instanceof HttpError)) console.error(err);
  if (err.retryAfter) {
    res.set('Retry-After', String(err.retryAfter));
    return res.status(status).json({ message: err.message, retry_after_seconds: err.retryAfter });
  }
  // a machine-readable reason, for the few errors the interface reacts to (DUPLICATE_AUCTION, QUOTA_EXHAUSTED, ...)
  res.status(status).json({ message: err.message || 'Something went wrong', ...(err instanceof HttpError && typeof err.code === 'string' ? { code: err.code } : {}) });
});

module.exports = app;
