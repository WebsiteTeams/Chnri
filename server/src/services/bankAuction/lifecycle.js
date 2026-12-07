// Where a bank's auction is in time, worked out on the server.
//
//   UPCOMING   before it starts
//   LIVE       from the start until the end (the whole start day if no end was given)
//   COMPLETED  after a stated end
//   EXPIRED    the day has passed and no end was stated, so nobody can say it finished
//   CANCELLED  only ever set by an administrator
//
// An administrator's hand-set status wins over the dates (auctionStatusLocked),
// so a cancelled or postponed auction is never "corrected" by the clock.
const { BankAuctionProperty } = require('../../models/BankAuction');

const IST_OFFSET_MS = 330 * 60 * 1000; // India has no daylight saving: +05:30 all year
const DAY = 86400000;

/** A date typed as a calendar day (stored at UTC midnight) plus "HH:mm" on the Indian clock → the exact moment. */
function istMoment(day, time = '00:00') {
  if (!day) return null;
  const d = new Date(day);
  const [h, m] = /^\d{2}:\d{2}$/.test(time || '') ? time.split(':').map(Number) : [0, 0];
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m) - IST_OFFSET_MS);
}

/** The moments an auction starts and ends, from the dates a person entered. */
function momentsOf(auction = {}) {
  const startAt = istMoment(auction.startDate, auction.time);
  // an end given only as a day runs to the end of that day; no end at all stays empty
  const endAt = auction.endDate ? new Date(istMoment(auction.endDate, '00:00').getTime() + DAY - 1000) : null;
  return { startAt, endAt };
}

/** The status the dates give, at `now`. Never returns CANCELLED: only people cancel. */
function statusByDates(auction = {}, now = new Date()) {
  const { startAt, endAt } = momentsOf(auction);
  if (!startAt) return 'UPCOMING';
  if (now < startAt) return 'UPCOMING';
  if (endAt) return now <= endAt ? 'LIVE' : 'COMPLETED';
  const dayEnd = new Date(istMoment(auction.startDate, '00:00').getTime() + DAY - 1000);
  return now <= dayEnd ? 'LIVE' : 'EXPIRED';
}

/** Applies the dates to a listing document in memory (startAt, endAt and, unless locked, the status). */
function applyDates(listing, now = new Date()) {
  const { startAt, endAt } = momentsOf(listing.auction);
  listing.auction.startAt = startAt || undefined;
  listing.auction.endAt = endAt || undefined;
  if (!listing.auctionStatusLocked) listing.auctionStatus = statusByDates(listing.auction, now);
}

/**
 * Brings stored statuses up to date. Idempotent: running it twice, or from
 * several servers at once, writes the same values. Returns how many changed.
 */
async function refreshStatuses(now = new Date()) {
  const open = await BankAuctionProperty.find({ auctionStatusLocked: { $ne: true }, auctionStatus: { $in: ['UPCOMING', 'LIVE'] }, 'auction.startDate': { $exists: true } })
    .select('auction auctionStatus').lean();
  let changed = 0;
  for (const l of open) {
    const next = statusByDates(l.auction, now);
    if (next !== l.auctionStatus) {
      const r = await BankAuctionProperty.updateOne({ _id: l._id, auctionStatus: l.auctionStatus, auctionStatusLocked: { $ne: true } }, { $set: { auctionStatus: next } });
      changed += r.modifiedCount;
    }
  }
  return changed;
}

let lastRun = 0;
/** For public requests: runs the refresh at most once a minute per process. */
async function ensureFresh() {
  if (Date.now() - lastRun < 60_000) return;
  lastRun = Date.now();
  await refreshStatuses().catch((e) => console.error('[bank-auction] status refresh failed:', e.message));
}

/** Starts the periodic refresh. Not started under test. */
function startScheduler(everyMs = 10 * 60 * 1000) {
  refreshStatuses().catch((e) => console.error('[bank-auction] status refresh failed:', e.message));
  const timer = setInterval(() => refreshStatuses().catch((e) => console.error('[bank-auction] status refresh failed:', e.message)), everyMs);
  timer.unref();
  return timer;
}

module.exports = { istMoment, momentsOf, statusByDates, applyDates, refreshStatuses, ensureFresh, startScheduler };
