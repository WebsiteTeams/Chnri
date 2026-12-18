// The filters the telecaller's list and the admin's queue share: status,
// trigger, date the lead reached the queue, and a search by name, phone or ID.
const Lead = require('../../models/Lead');
const { HttpError, escapeRegex } = require('../../utils/helpers');

const day = (value, addDays = 0) => {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+05:30`) : null;
  if (!at || Number.isNaN(at.getTime())) throw new HttpError(400, 'Dates must look like 2026-01-31');
  return new Date(at.getTime() + addDays * 24 * 60 * 60 * 1000);
};

/** Adds what `query` asks for to `filter`. */
function applyFilters(filter, query) {
  if (query.status) {
    if (!Lead.TELECALLING_STATUSES.includes(query.status)) throw new HttpError(400, 'Invalid status filter');
    filter['telecalling.status'] = query.status;
  }
  if (query.trigger) {
    if (query.trigger !== 'ENQUIRY' && !Lead.TRIGGERS.includes(query.trigger)) throw new HttpError(400, 'Invalid trigger filter');
    filter['telecalling.trigger'] = query.trigger === 'ENQUIRY' ? null : query.trigger;
  }
  if (query.from || query.to) {
    filter['telecalling.queuedAt'] = {
      ...(query.from ? { $gte: day(query.from) } : {}),
      ...(query.to ? { $lt: day(query.to, 1) } : {}),
    };
  }
  const q = String(query.q || '').trim();
  if (q) {
    const text = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: text }, { phone: text }];
    // the lead ID as shown on screen (LD-1A2B3C), or the whole database id
    const code = /^(?:LD-)?([0-9a-f]{6}|[0-9a-f]{24})$/i.exec(q);
    if (code) filter.$or.push({ $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: `${code[1].toLowerCase()}$` } } });
  }
  return filter;
}

module.exports = { applyFilters };
