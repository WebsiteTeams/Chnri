// What the "Auction starts in" clock shows. Kept free of React so it can be tested alone.

const SECOND = 1000; const MINUTE = 60 * SECOND; const HOUR = 60 * MINUTE; const DAY = 24 * HOUR;

/** A number of milliseconds as whole days, hours, minutes and seconds (never negative). */
export function partsOf(ms) {
  const left = Math.max(0, Math.floor(ms / SECOND) * SECOND);
  return { days: Math.floor(left / DAY), hours: Math.floor((left % DAY) / HOUR), minutes: Math.floor((left % HOUR) / MINUTE), seconds: Math.floor((left % MINUTE) / SECOND), total: left };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The same time in words, for people who cannot see the digits: "3 days, 4 hours and 12 minutes". Seconds are left out so it does not change every second. */
export function wordsOf(ms) {
  const { days, hours, minutes, total } = partsOf(ms);
  if (total < MINUTE) return 'less than a minute';
  const bits = [];
  if (days) bits.push(plural(days, 'day'));
  if (hours) bits.push(plural(hours, 'hour'));
  if (minutes && !days) bits.push(plural(minutes, 'minute'));
  if (days && !bits.length) bits.push(plural(0, 'hour'));
  return bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}` : bits[0];
}

/**
 * What to show for a listing at `now` (a millisecond timestamp, already corrected to the server's clock).
 * kind: 'starts' counting down to the start, 'ends' counting down to the end of a live auction,
 *       'live' live with no stated end, 'starting' the start has passed but the server has not caught up yet,
 *       'over' finished or expired, 'cancelled', 'tba' no start time given.
 */
export function stateOf({ auctionStatus, startAt, endAt }, now) {
  const start = startAt ? new Date(startAt).getTime() : null;
  const end = endAt ? new Date(endAt).getTime() : null;
  if (auctionStatus === 'CANCELLED') return { kind: 'cancelled', label: 'This auction was cancelled' };
  if (auctionStatus === 'COMPLETED' || auctionStatus === 'EXPIRED') return { kind: 'over', label: auctionStatus === 'COMPLETED' ? 'This auction has ended' : 'This auction date has passed' };
  if (auctionStatus === 'LIVE') {
    if (end && end > now) return { kind: 'ends', label: 'Auction ends in', ms: end - now };
    return { kind: 'live', label: 'This auction is live today' };
  }
  if (!start) return { kind: 'tba', label: 'Auction date to be announced' };
  if (start > now) return { kind: 'starts', label: 'Auction starts in', ms: start - now };
  return { kind: 'starting', label: 'The auction is starting now' };
}
