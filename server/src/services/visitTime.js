// Site visits happen between 9 AM and 6 PM India time, on a half-hour grid.
const OPEN = 9 * 60;
const CLOSE = 18 * 60;
const STEP = 30;

/** Today's date (YYYY-MM-DD) and minutes since midnight, in India. */
function istNow(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const toMinutes = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const slotOf = (hhmm) => { const m = toMinutes(hhmm); return m < 12 * 60 ? 'morning' : m < 16 * 60 ? 'afternoon' : 'evening'; };

/** The times still open on a day: from now (rounded up to 15 minutes) on today, from 9 AM on a later day. */
function timesFor(date, now = new Date()) {
  const cur = istNow(now);
  if (date < cur.date) return [];
  let from = OPEN;
  if (date === cur.date) from = Math.max(OPEN, Math.ceil(cur.minutes / 15) * 15);
  const out = [];
  for (let m = from; m <= CLOSE; m += STEP) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return out;
}

/** An error message if this time cannot be booked on this day, else null. */
function timeProblem(date, hhmm, now = new Date()) {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return 'Pick a time';
  const m = toMinutes(hhmm);
  if (m < OPEN || m > CLOSE) return 'Site visits are available between 9 AM and 6 PM';
  const cur = istNow(now);
  if (date < cur.date) return 'Pick a date in the future';
  if (date === cur.date && m < cur.minutes - 10) return 'That time has already passed today';
  return null;
}

module.exports = { istNow, slotOf, timesFor, timeProblem, OPEN, CLOSE, STEP };
