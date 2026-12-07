// Adds the sample bank auction properties to whichever database the server's .env points at,
// without wiping anything: existing users, plans and listings are left alone.
//   node src/db/addBankAuctions.js
require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connect } = require('../config/db');
const User = require('../models/User');
const { SubscriptionPlan } = require('../models/Subscription');
const { seedBankAuctions } = require('./seedBankAuctions');

(async () => {
  await connect();
  const admin = await User.findOne({ email: 'admin@demo.com' });
  if (!admin) throw new Error('admin@demo.com does not exist in this database, so there is nobody to approve the listings. Nothing was added.');
  const plan = (await SubscriptionPlan.findOne({ slug: 'bank-auction-standard' }))
    || (await SubscriptionPlan.create({ name: 'Bank Auction Standard', slug: 'bank-auction-standard', description: 'Up to 10 bank auction listings a year.', features: { bankAuctionListings: true }, bankAuctionQuota: 10, periodDays: 365 }));
  // the owner, agent, builder and service demo accounts may all list bank auctions, so each needs a plan
  const { UserSubscription } = require('../models/Subscription');
  const { grantPlan } = require('../services/subscription');
  for (const email of ['owner@demo.com', 'agent@demo.com', 'builder@demo.com', 'service@demo.com']) {
    const u = await User.findOne({ email });
    if (u && !(await UserSubscription.exists({ user: u._id, status: 'ACTIVE' }))) { await grantPlan({ userId: u._id, plan, grantedBy: admin._id, note: 'Demo data' }); console.log(`plan granted: ${email}`); }
  }
  const hash = await bcrypt.hash('Test@123', 10);
  const result = await seedBankAuctions({ User, hash, admin, plan });
  console.log(`database: ${mongoose.connection.name}; listings added now: ${result.count}`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
