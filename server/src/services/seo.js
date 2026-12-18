// Search-engine addresses: sitemap.xml and robots.txt.
//
// Only what a stranger may open is listed. Each section uses the same test the
// public pages use, so a listing that answers 404 to the public is not here:
//   properties   status 'active' (approved and open) and the advertiser not suspended / unapproved
//   projects     verified
//   services     status 'active' and the provider not suspended / unapproved
//   people       active agents and builders that are approved
//   microsites   published, and the listing or project behind them still public
//   auctions     approved and published bank auctions
//   articles     approved Community articles whose author is in good standing (no other Community page)
// Dashboards, admin, sign-in, registration, account and embed pages are never listed.
const Property = require('../models/Property');
const Project = require('../models/Project');
const ServiceOffering = require('../models/ServiceOffering');
const User = require('../models/User');
const Microsite = require('../models/Microsite');
const { BankAuctionProperty } = require('../models/BankAuction');
const { primaryClientOrigin } = require('../config/origins');
const { hiddenOwnerIds } = require('./serviceProvider');
const { Post: CommunityPost } = require('../models/Community');
const community = require('./community');

const MAX_URLS = 45000; // the protocol allows 50,000 per file
const STATIC_PAGES = ['/', '/properties', '/projects', '/agents', '/builders', '/services', '/bank-auction-properties', '/jobs', '/about', '/contact'];
const PURPOSES = ['sale', 'rent'];

/** Paths search engines must not crawl (also used to explain robots.txt). */
const DISALLOWED = ['/dashboard', '/staff', '/login', '/register', '/forgot-password', '/reset-password', '/account', '/rentals', '/embed/', '/property-microsite', '/community'];

const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

/** The public site's address: SITE_URL if set, otherwise the first CLIENT_URL. */
const siteOrigin = () => String(process.env.SITE_URL || '').trim().replace(/\/+$/, '') || primaryClientOrigin();

const seg = (s) => encodeURIComponent(String(s));

async function collect() {
  const hidden = await hiddenOwnerIds();
  const live = { status: 'active', user: { $nin: hidden } };
  const jobs = require('./jobs'); const JobRequirement = require('../models/JobRequirement');
  const [properties, projects, services, people, microsites, auctions, cities, openJobs] = await Promise.all([
    Property.find(live).select('slug updatedAt').sort({ updatedAt: -1 }).limit(MAX_URLS).lean(),
    Project.find({ verificationStatus: 'verified' }).select('slug updatedAt').sort({ updatedAt: -1 }).limit(5000).lean(),
    ServiceOffering.find(live).select('slug updatedAt').sort({ updatedAt: -1 }).limit(5000).lean(),
    User.find({ status: 'active', role: { $in: ['agent', 'builder'] }, approvalStatus: { $nin: ['pending', 'rejected'] } }).select('_id updatedAt').limit(5000).lean(),
    Microsite.find({ status: 'published' }).select('slug property project updatedAt').limit(5000).lean(),
    BankAuctionProperty.find({ verificationStatus: 'APPROVED', publicationStatus: 'PUBLISHED', auctionStatus: { $in: ['UPCOMING', 'LIVE', 'COMPLETED'] } }).select('slug updatedAt').limit(5000).lean(),
    Property.distinct('city', live),
    jobs.publicFilter().then((f) => JobRequirement.find(f).select('slug updatedAt').sort({ publishedAt: -1 }).limit(5000).lean()),
  ]);

  // a microsite is listed only while the listing or project behind it is public
  const propertyIds = microsites.filter((m) => m.property).map((m) => m.property);
  const projectIds = microsites.filter((m) => m.project).map((m) => m.project);
  const [okProperties, okProjects] = await Promise.all([
    Property.find({ _id: { $in: propertyIds }, ...live }).distinct('_id'),
    Project.find({ _id: { $in: projectIds }, verificationStatus: 'verified' }).distinct('_id'),
  ]);
  const okP = new Set(okProperties.map(String)); const okJ = new Set(okProjects.map(String));
  const sites = microsites.filter((m) => (m.property ? okP.has(String(m.property)) : m.project ? okJ.has(String(m.project)) : false));

  return { properties, projects, services, people, sites, auctions, openJobs, cities: cities.filter(Boolean).sort() };
}

const articles = async () => CommunityPost.find({ type: 'article', status: 'approved', author: { $nin: await community.hiddenUserIds() } })
  .select('title updatedAt').sort({ publishedAt: -1 }).limit(5000).lean();

/** [{ loc, lastmod? }], no duplicates, https addresses only when the site address is https. */
async function entries() {
  const origin = siteOrigin();
  if (!origin) return [];
  const d = await collect();
  const out = new Map();
  const add = (path, lastmod) => { const loc = `${origin}${path}`; if (!out.has(loc)) out.set(loc, lastmod ? { loc, lastmod: new Date(lastmod).toISOString() } : { loc }); };

  STATIC_PAGES.forEach((p) => add(p));
  PURPOSES.forEach((p) => add(`/properties?purpose=${p}`));
  for (const city of d.cities) for (const p of PURPOSES) add(`/properties?purpose=${p}&city=${seg(city)}`);
  d.properties.forEach((r) => add(`/property/${seg(r.slug)}`, r.updatedAt));
  d.projects.forEach((r) => add(`/project/${seg(r.slug)}`, r.updatedAt));
  d.services.forEach((r) => add(`/service/${seg(r.slug)}`, r.updatedAt));
  d.people.forEach((r) => add(`/profile/${r._id}`, r.updatedAt));
  d.sites.forEach((r) => add(`/site/${seg(r.slug)}`, r.updatedAt));
  d.auctions.forEach((r) => add(`/bank-auction-properties/${seg(r.slug)}`, r.updatedAt));
  d.openJobs.forEach((r) => add(`/jobs/${seg(r.slug)}`, r.updatedAt));
  (await articles()).forEach((r) => add(community.articlePath(r), r.updatedAt));
  return [...out.values()].slice(0, MAX_URLS);
}

async function sitemapXml() {
  const rows = await entries();
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.map((r) => `  <url><loc>${esc(r.loc)}</loc>${r.lastmod ? `<lastmod>${r.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}

function robotsTxt() {
  const origin = siteOrigin();
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /community/article/', // the longer rule wins over Disallow: /community
    ...DISALLOWED.map((p) => `Disallow: ${p}`),
    '',
    ...(origin ? [`Sitemap: ${origin}/sitemap.xml`] : []),
    '',
  ].join('\n');
}

module.exports = { sitemapXml, robotsTxt, entries, siteOrigin, DISALLOWED, STATIC_PAGES };
