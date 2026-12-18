// Subscription plans and who holds them. The product has no payments yet, so a
// plan is granted by an administrator (or, later, by a payment provider that
// calls the same service). Nothing here decides whether a property is approved:
// a subscription only says a person may SUBMIT, and for how many listings.
const mongoose = require('mongoose');

const { Schema } = mongoose;

const planSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  slug: { type: String, required: true, trim: true, lowercase: true, unique: true, maxlength: 80 },
  description: { type: String, trim: true, maxlength: 500 },
  active: { type: Boolean, default: true },
  // what the plan includes: new entitlements are new keys here, not new systems
  features: { bankAuctionListings: { type: Boolean, default: false }, videoStudio: { type: Boolean, default: false } },
  bankAuctionQuota: { type: Number, min: 0, default: 0 }, // listings per subscription period
  videoQuota: { type: Number, min: 0, default: 0 }, // Video Studio videos per subscription period
  periodDays: { type: Number, min: 1, max: 3650, default: 365 },
  price: { type: Number, min: 0 }, // shown to people; nothing charges it
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

const subscriptionSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  plan: { type: Schema.Types.ObjectId, ref: 'SubscriptionPlan', required: true },
  status: { type: String, enum: ['ACTIVE', 'REVOKED'], default: 'ACTIVE', index: true },
  startsAt: { type: Date, default: Date.now },
  endsAt: { type: Date, required: true },
  // copied from the plan when granted, so changing a plan never changes what someone already holds
  features: { bankAuctionListings: { type: Boolean, default: false }, videoStudio: { type: Boolean, default: false } },
  videoQuota: { type: Number, min: 0, default: 0 },
  videoUsed: { type: Number, min: 0, default: 0 },
  bankAuctionQuota: { type: Number, min: 0, default: 0 },
  bankAuctionUsed: { type: Number, min: 0, default: 0 }, // reserved or consumed listings
  grantedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  note: { type: String, trim: true, maxlength: 300 },
  revokedAt: { type: Date },
  revokedBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
subscriptionSchema.index({ user: 1, status: 1, endsAt: -1 });

// every change to a quota, so the balance can always be explained and a refund can never happen twice
const quotaSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  subscription: { type: Schema.Types.ObjectId, ref: 'UserSubscription', required: true, index: true },
  listing: { type: Schema.Types.ObjectId, ref: 'BankAuctionProperty', index: true },
  type: { type: String, enum: ['RESERVE', 'REFUND'], required: true },
  amount: { type: Number, required: true }, // +1 uses a listing, -1 gives one back
  // one row per (listing, kind): a repeated submit or a repeated refund hits this index and changes nothing
  key: { type: String, required: true, unique: true },
  reason: { type: String, trim: true, maxlength: 300 },
}, { timestamps: true });

module.exports = {
  SubscriptionPlan: mongoose.models.SubscriptionPlan || mongoose.model('SubscriptionPlan', planSchema),
  UserSubscription: mongoose.models.UserSubscription || mongoose.model('UserSubscription', subscriptionSchema),
  QuotaTransaction: mongoose.models.QuotaTransaction || mongoose.model('QuotaTransaction', quotaSchema),
};
