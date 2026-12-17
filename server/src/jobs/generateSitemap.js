// Writes sitemap.xml to a file, for hosts that cannot forward /sitemap.xml to the API.
//   node src/jobs/generateSitemap.js [output-path]      (default: ./sitemap.xml)
// Needs SITE_URL (or CLIENT_URL) and the database settings, like the API itself.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { connect } = require('../config/db');
const seo = require('../services/seo');

(async () => {
  try {
    if (!seo.siteOrigin()) throw new Error('Set SITE_URL (or CLIENT_URL) first');
    await connect();
    const out = path.resolve(process.argv[2] || 'sitemap.xml');
    const xml = await seo.sitemapXml();
    fs.writeFileSync(out, xml, 'utf8');
    console.log(`✔ ${(xml.match(/<loc>/g) || []).length} address(es) written to ${out}`);
    process.exit(0);
  } catch (e) {
    console.error('✖ sitemap not written:', e.message);
    process.exit(1);
  }
})();
