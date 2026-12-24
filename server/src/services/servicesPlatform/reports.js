// Numbers for the admin Services reports.
const ServiceProviderProfile = require('../../models/ServiceProviderProfile');
const ServiceBooking = require('../../models/ServiceBooking');
const ServicePayment = require('../../models/ServicePayment');
const Lead = require('../../models/Lead');
const ServiceReview = require('../../models/ServiceReview');

/** `scope` is the list of provider ids this staff member may see. */
async function summary(scope) {
  const inScope = { user: { $in: scope } };
  const bookingScope = { provider: { $in: scope } };
  const homeIn = { ...inScope, divisions: 'home' };
  const proIn = { ...inScope, $or: [{ divisions: 'professional' }, { divisions: { $exists: false } }, { divisions: { $size: 0 } }] };
  const [totalProviders, homeProviders, proProviders, verifiedPro, verifiedHome, pendingPro, pendingHome, enquiries, byStatus, revenue, openDisputes, reviews] = await Promise.all([
    ServiceProviderProfile.countDocuments(inScope),
    ServiceProviderProfile.countDocuments(homeIn),
    ServiceProviderProfile.countDocuments(proIn),
    ServiceProviderProfile.countDocuments({ ...proIn, lifecycleStatus: 'active' }),
    ServiceProviderProfile.countDocuments({ ...homeIn, homeStatus: 'active' }),
    ServiceProviderProfile.countDocuments({ ...proIn, lifecycleStatus: { $in: ['submitted', 'under_review'] } }),
    ServiceProviderProfile.countDocuments({ ...homeIn, homeStatus: 'submitted' }),
    Lead.countDocuments({ receiver: { $in: scope }, source: 'service', professional: { $ne: null } }),
    ServiceBooking.aggregate([{ $match: bookingScope }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    ServicePayment.aggregate([{ $match: { provider: { $in: scope }, status: 'succeeded' } }, { $group: { _id: '$kind', total: { $sum: '$amount' } } }]),
    ServiceBooking.countDocuments({ ...bookingScope, 'dispute.status': 'open' }),
    ServiceReview.countDocuments({ provider: { $in: scope }, status: 'visible' }),
  ]);
  const n = (s) => byStatus.find((r) => r._id === s)?.n || 0;
  const sum = (k) => revenue.find((r) => r._id === k)?.total || 0;
  const round = (x) => Math.round(x * 100) / 100;
  return {
    providers: { total: totalProviders, professional: proProviders, home: homeProviders, verified: { professional: verifiedPro, home: verifiedHome }, pending_verification: { professional: pendingPro, home: pendingHome } },
    professional: { enquiries },
    home: {
      bookings: { total: byStatus.reduce((a, r) => a + r.n, 0), by_status: Object.fromEntries(['pending', 'accepted', 'rejected', 'assigned', 'in_progress', 'completed', 'cancelled'].map((s) => [s, n(s)])), completed: n('completed'), cancelled: n('cancelled') },
      open_disputes: openDisputes,
    },
    revenue: { collected: round(sum('charge')), refunded: round(sum('refund')), net: round(sum('charge') - sum('refund')) },
    reviews,
  };
}

/** Revenue by day (India time) for a date range. */
async function revenueByDay(scope, from, to) {
  const rows = await ServicePayment.aggregate([
    { $match: { provider: { $in: scope }, status: 'succeeded', createdAt: { $gte: from, $lt: to } } },
    { $group: { _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:30' } }, kind: '$kind' }, total: { $sum: '$amount' } } },
    { $sort: { '_id.day': 1 } },
  ]);
  const days = new Map();
  for (const r of rows) {
    const d = days.get(r._id.day) || { day: r._id.day, collected: 0, refunded: 0 };
    d[r._id.kind === 'charge' ? 'collected' : 'refunded'] = Math.round(r.total * 100) / 100;
    days.set(r._id.day, d);
  }
  return [...days.values()].map((d) => ({ ...d, net: Math.round((d.collected - d.refunded) * 100) / 100 }));
}

module.exports = { summary, revenueByDay };
