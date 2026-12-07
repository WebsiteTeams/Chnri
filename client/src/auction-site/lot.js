// The figures and the timeline on an auction property's website, worked out from what the listing says.
import { dateTime, dayOnly } from '../utils/bankAuction.js';

const DAY = 86400000;
// a date given as a calendar day is over at the end of that day
const endOfDay = (value) => new Date(value).getTime() + DAY - 1000;

/**
 * The key dates in the order they happen. Each is "done" once it has passed, the first one still ahead is "now"
 * (shown as the next step) and the rest are "next". Only dates the listing gives appear; nothing is made up.
 */
export function stepsOf(a = {}, now = Date.now()) {
  const list = [
    a.noticeDate && { key: 'notice', label: 'Notice published', when: dayOnly(a.noticeDate), at: endOfDay(a.noticeDate) },
    a.inspectionStart && {
      key: 'inspection', label: 'Property inspection',
      when: `${dayOnly(a.inspectionStart)}${a.inspectionEnd ? ` to ${dayOnly(a.inspectionEnd)}` : ''}`, at: endOfDay(a.inspectionEnd || a.inspectionStart),
    },
    a.emdDeadline && { key: 'emd', label: 'EMD deadline', when: dayOnly(a.emdDeadline), at: endOfDay(a.emdDeadline) },
    a.bidDeadline && { key: 'bid', label: 'Bid deadline', when: dayOnly(a.bidDeadline), at: endOfDay(a.bidDeadline) },
    a.startAt && { key: 'start', label: 'Auction starts', when: dateTime(a.startAt), at: new Date(a.startAt).getTime() },
    a.endAt && { key: 'end', label: 'Auction ends', when: dateTime(a.endAt), at: new Date(a.endAt).getTime() },
  ].filter(Boolean).sort((x, y) => x.at - y.at);
  let nextFound = false;
  return list.map((s) => {
    if (s.at < now) return { ...s, state: 'done' };
    if (!nextFound) { nextFound = true; return { ...s, state: 'now' }; }
    return { ...s, state: 'next' };
  });
}

/** What the money figures say: the EMD as a share of the reserve price, and how far the reserve is under the stated valuation. */
export function valuationInsight(f = {}) {
  const reserve = Number(f.reservePrice) || 0;
  const emd = Number(f.emdAmount) || 0;
  const valuation = Number(f.propertyValuation) || 0;
  const emdPercent = f.emdPercentage != null ? Number(f.emdPercentage) : (reserve && emd ? Math.round((emd / reserve) * 1000) / 10 : null);
  const below = reserve && valuation > reserve ? Math.round(((valuation - reserve) / valuation) * 100) : null;
  return { emdPercent: emdPercent != null && Number.isFinite(emdPercent) ? emdPercent : null, belowValuation: below && below > 0 ? below : null };
}
