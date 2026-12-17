// CSV and Excel exports of the telecalling figures.
const TelecallingEmployee = require('../../models/TelecallingEmployee');
const { CallLog, FollowUp, Activity } = require('../../models/TelecallingWork');
const metrics = require('./metrics');
const { verified } = require('./calls');
const { writeWorkbook } = require('../../utils/xlsx');
const { HttpError } = require('../../utils/helpers');

const MAX_ROWS = 10000;

const when = (date) => (date ? new Date(date).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '');
const words = (value) => (value ? value.replace(/-/g, ' ') : '');

const TEAM = [
  ['Employee', (r) => r.name], ['Employee ID', (r) => r.code], ['Employment', (r) => r.employment_status],
  ['Assigned', (r) => r.assigned], ['Contacted', (r) => r.contacted], ['Confirmed by phone', (r) => r.phone_verified],
  ['Not contacted', (r) => r.not_contacted], ['Contact rate %', (r) => r.contact_rate], ['Interested', (r) => r.interested],
  ['Follow-up', (r) => r.follow_up], ['Site visits', (r) => r.site_visits], ['Converted', (r) => r.converted], ['Lost', (r) => r.lost],
  ['Moved to someone else', (r) => r.moved_on], ['Conversion rate %', (r) => r.conversion_rate],
  ['Total calls', (r) => r.calls.total], ['Incoming', (r) => r.calls.incoming], ['Outgoing', (r) => r.calls.outgoing],
  ['Answered', (r) => r.calls.answered], ['Unanswered', (r) => r.calls.unanswered],
  ['Average call seconds', (r) => r.calls.average_duration], ['Last activity', (r) => when(r.last_activity_at)],
];

/** Refuses rather than silently cutting a report short. */
async function capped(query) {
  const rows = await query.limit(MAX_ROWS + 1);
  if (rows.length > MAX_ROWS) throw new HttpError(422, 'This report is too large. Choose a shorter period.');
  return rows;
}

const WHO = { path: 'employee', select: 'user', populate: { path: 'user', select: 'name' } };

const table = (columns, rows) => [columns.map((c) => c[0]), ...rows.map((r) => columns.map((c) => c[1](r) ?? ''))];

/* Each builds a header row followed by data rows. `one` is the single employee
 * the report was narrowed to, if any. */
const REPORTS = {
  team: { name: 'Team performance', build: async (p, team) => table(TEAM, await metrics.forEmployees(team, p)) },
  status: {
    name: 'Lead status breakdown',
    build: async (p, team) => {
      const rows = await metrics.forEmployees(team, p);
      const statuses = Object.keys(rows[0]?.statuses || {});
      return [['Employee', 'Assigned', ...statuses.map(words), 'moved to someone else'],
        ...rows.map((r) => [r.name, r.assigned, ...statuses.map((s) => r.statuses[s]), r.moved_on])];
    },
  },
  calls: {
    name: 'Call history',
    build: async (p, team, one) => {
      const filter = { calledAt: metrics.within(p), ...metrics.COUNTED, ...(one ? { employee: one._id } : {}) };
      const rows = await capped(CallLog.find(filter).sort({ calledAt: -1 }).populate('lead', 'name phone').populate(WHO).lean());
      return table([
        ['When', (c) => when(c.calledAt)], ['Employee', (c) => c.employee?.user?.name], ['Customer', (c) => c.lead?.name],
        ['Phone', (c) => c.lead?.phone || c.customerPhone], ['Direction', (c) => c.direction],
        ['Outcome recorded', (c) => words(c.disposition)],
        ['Phone system', (c) => (c.providerDisposition ? (verified(c) ? 'answered' : 'not answered') : '')],
        ['Seconds', (c) => (verified(c) ? c.duration : '')], ['Note', (c) => c.note],
      ], rows);
    },
  },
  followups: {
    name: 'Follow-ups',
    // everything still pending, and what was closed in the period
    build: async (p, team, one) => {
      const filter = { $or: [{ state: 'scheduled' }, { closedAt: metrics.within(p) }], ...(one ? { employee: one._id } : {}) };
      const rows = await capped(FollowUp.find(filter).sort({ dueAt: 1 }).populate('lead', 'name phone').populate(WHO).lean());
      const now = new Date();
      return table([
        ['Due', (f) => when(f.dueAt)], ['Employee', (f) => f.employee?.user?.name], ['Customer', (f) => f.lead?.name],
        ['Phone', (f) => f.lead?.phone], ['State', (f) => (f.state === 'scheduled' && f.dueAt < now ? 'overdue' : f.state)],
        ['Closed', (f) => when(f.closedAt)], ['Note', (f) => f.note],
      ], rows);
    },
  },
  conversions: {
    name: 'Conversions',
    build: async (p, team, one) => {
      const filter = { to: 'converted', createdAt: metrics.within(p), ...(one ? { by: one.user._id } : {}) };
      const rows = await capped(Activity.find(filter).sort({ createdAt: -1 }).populate('by', 'name')
        .populate({ path: 'lead', select: 'name phone source +telecalling' }).lean());
      return table([
        ['Converted on', (a) => when(a.createdAt)], ['Employee', (a) => a.by?.name], ['Customer', (a) => a.lead?.name],
        ['Phone', (a) => a.lead?.phone], ['Source', (a) => a.lead?.source], ['Note', (a) => a.text],
      ], rows.filter((a) => a.lead?.telecalling?.status === 'converted')); // not since reopened
    },
  },
  employee: {
    name: 'Employee performance',
    needsEmployee: true,
    build: async (p, team) => {
      const [r] = await metrics.forEmployees(team, p);
      return [['Measure', 'Value'], ...TEAM.map(([label, value]) => [label, value(r) ?? '']),
        ...Object.entries(r.statuses).map(([s, n]) => [`Status: ${words(s)}`, n]),
        ['Follow-ups upcoming', r.follow_ups.upcoming], ['Follow-ups overdue', r.follow_ups.overdue],
        ['Follow-ups completed', r.follow_ups.completed], ['Follow-ups cancelled', r.follow_ups.cancelled]];
    },
  },
};

/** A spreadsheet must not run what a customer typed as a formula. */
const csvCell = (value) => {
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
// the byte order mark makes Excel read names in Indian scripts correctly
const toCsv = (rows) => `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

async function build({ report, format, employeeId, period }) {
  if (!Object.hasOwn(REPORTS, report)) throw new HttpError(400, 'Unknown report');
  if (!['csv', 'xlsx'].includes(format)) throw new HttpError(400, 'Choose csv or xlsx');
  const kind = REPORTS[report];
  if (kind.needsEmployee && !employeeId) throw new HttpError(400, 'Choose an employee for this report');
  const team = (await TelecallingEmployee.find(employeeId ? { _id: employeeId } : {}).populate('user', 'name lastLoginAt').lean())
    .filter((e) => e.user);
  if (employeeId && !team.length) throw new HttpError(404, 'Employee not found');
  const rows = await kind.build(period, team, employeeId ? team[0] : null);
  const filename = `rni-telecalling-${report}-${period.from}-to-${period.to}.${format}`;
  if (format === 'csv') return { filename, type: 'text/csv; charset=utf-8', body: toCsv(rows) };
  return {
    filename,
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    body: writeWorkbook([{ name: kind.name.slice(0, 31), rows, widths: rows[0].map(() => 20) }]),
  };
}

module.exports = { build };
