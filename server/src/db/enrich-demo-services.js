// Adds the demo microsite content to the sample listings of an existing
// database without re-seeding it. Only listings of the two demo accounts are
// touched, matched by title, and only fields that are still empty are filled.
//
//   node src/db/enrich-demo-services.js            shows what would change
//   node src/db/enrich-demo-services.js --apply    writes it
//
// A database that is not on this machine additionally needs --remote.
require('dotenv').config();
const mongoose = require('mongoose');
const { connect } = require('../config/db');
const User = require('../models/User');
const ServiceOffering = require('../models/ServiceOffering');
const { demoSite, DEMO_TITLES, DEMO_EMAILS } = require('./serviceDemo');

const empty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

async function run() {
  const apply = process.argv.includes('--apply');
  const target = process.env.MONGODB_URI || 'mongodb://localhost';
  const local = /^mongodb:\/\/(localhost|127\.0\.0\.1)[:/]?/.test(target);
  if (apply && !local && !process.argv.includes('--remote')) {
    throw new Error('This database is not on this machine. Add --remote if you really mean to change it.');
  }
  await connect();
  console.log(`Database: ${mongoose.connection.name} (${local ? 'this machine' : 'remote'})`);
  const owners = await User.find({ email: { $in: DEMO_EMAILS }, role: 'service' }).distinct('_id');
  const listings = await ServiceOffering.find({ user: { $in: owners }, title: { $in: DEMO_TITLES } }).lean();

  let changed = 0;
  for (const listing of listings) {
    const set = Object.fromEntries(Object.entries(demoSite(listing.title)).filter(([key]) => empty(listing[key])));
    if (!Object.keys(set).length) continue;
    changed += 1;
    console.log(`${apply ? 'Filling' : 'Would fill'} "${listing.title}": ${Object.keys(set).join(', ')}`);
    if (apply) await ServiceOffering.updateOne({ _id: listing._id }, { $set: set }, { runValidators: true });
  }
  console.log(`${listings.length} demo listing(s) found, ${changed} ${apply ? 'updated' : 'to update'}.${apply || !changed ? '' : ' Nothing was written. Add --apply to write.'}`);
}

run()
  .catch((e) => { console.error('✖', e.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
