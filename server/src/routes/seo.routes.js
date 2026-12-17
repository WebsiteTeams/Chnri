// /api/seo: what search engines read. The public site forwards /sitemap.xml to
// here (client/vercel.json, docs/deploy/hostinger-security-headers.htaccess);
// /robots.txt is a static file in the client build with the same rules.
const router = require('express').Router();
const seo = require('../services/seo');
const { asyncHandler, HttpError } = require('../utils/helpers');

router.get('/sitemap.xml', asyncHandler(async (_req, res) => {
  if (!seo.siteOrigin()) throw new HttpError(503, 'SITE_URL / CLIENT_URL is not configured');
  res.set('Cache-Control', 'public, max-age=3600');
  res.type('application/xml').send(await seo.sitemapXml());
}));

router.get('/robots.txt', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.type('text/plain').send(seo.robotsTxt());
});

module.exports = router;
