// Telecalling performance figures. The admin dashboard, the telecaller's own
// page and the exports all come from here, so they cannot disagree.
// Definitions: docs/TELECALLING_PHASE1_AUDIT.md, section 14.
const Lead = require('../../models/Lead');
const TelecallingEmployee = require('../../models/TelecallingEmployee');
const TelecallingAssignment = require('../../models/TelecallingAssignment');
const { CallLog, FollowUp, Activity, StatusLog, DISPOSITIONS, REACHED } = require('../../models/TelecallingWork');
const { istNow } = require('../visitTime');
const { verified } = require('./calls');
const { FINISHED } = require('./assignment');
const { HttpError } = require('../../utils/helpers');

const DAY = 24 * 60 * 60 * 1000;
const MAX_DAYS = 366;
const STATUSES = Lead.TELECALLING_STATUSES;

const istDay = (date) => istNow(date).date;
const startOfDay = (day) => new Date(`${day}T00:00:00+05:30`);
const validDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(startOfDay(v).getTime()) && istDay(startOfDay(v)) === v;

/** `from` and `to` are India dates, both included. Default: the last 30 days. */
function period(query = {}) {
  const bad = () => new HttpError(400, 'Dates must look like 2026-01-31');
  const to = query.to || istDay(new Date());
  if (!validDay(to)) throw bad();
  const from = query.from || istDay(new Date(startOfDay(to).getTime() - 29 * DAY));
  if (!validDay(from)) throw bad();
  const start = startOfDay(from);
  const end = new Date(startOfDay(to).getTime() + DAY);
  if (start >= end) throw new HttpError(400, 'The start date must not be after the end date');
  if (end - start > MAX_DAYS * DAY) throw new HttpError(400, 'Choose a period of one year or less');
  return { from, to, start, end };
}

const within = (p) => ({ $gte: p.start, $lt: p.end });
const percent = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
const key = (v) => String(v || '');

/** A call the telecaller or Superfone has said something about. */
const COUNTED = { $or: [{ disposition: { $ne: null } }, { providerKey: { $ne: null } }] };
const CALL_FIELDS = 'lead employee direction disposition providerDisposition duration calledAt';

/** true: spoken to. false: not. null: no result yet. Superfone's word wins. */
function reached(call) {
  if (call.providerDisposition) return verified(call);
  return call.disposition ? REACHED.includes(call.disposition) : null;
}

function emptyCalls() {
  return {
    total: 0, incoming: 0, outgoing: 0, direction_unknown: 0, answered: 0, unanswered: 0, awaiting_result: 0,
    outcomes: Object.fromEntries(DISPOSITIONS.map((d) => [d, 0])), talkSeconds: 0, timed: 0, days: new Map(),
  };
}

function addCall(sum, call) {
  sum.total += 1;
  if (call.direction === 'inbound') sum.incoming += 1;
  else if (call.direction === 'outbound') sum.outgoing += 1;
  else sum.direction_unknown += 1;
  const spoke = reached(call);
  if (spoke === true) sum.answered += 1;
  else if (spoke === false) sum.unanswered += 1;
  else sum.awaiting_result += 1;
  if (call.disposition) sum.outcomes[call.disposition] += 1;
  // only the phone system times a call
  const seconds = verified(call) ? call.duration : 0;
  if (seconds) { sum.talkSeconds += seconds; sum.timed += 1; }
  const day = istDay(call.calledAt);
  const at = sum.days.get(day) || { calls: 0, answered: 0, talk: 0 };
  at.calls += 1;
  if (spoke) at.answered += 1;
  at.talk += seconds;
  sum.days.set(day, at);
}

/** One entry for every date in the period, so quiet days show as zero. */
function trend(sum, p) {
  const out = [];
  for (let t = p.start.getTime(); t < p.end.getTime(); t += DAY) {
    const day = istDay(new Date(t));
    const at = sum.days.get(day);
    out.push({
      date: day, calls: at?.calls || 0, answered: at?.answered || 0,
      other: (at?.calls || 0) - (at?.answered || 0), talk_minutes: Math.round((at?.talk || 0) / 60),
    });
  }
  return out;
}

const finishCalls = ({ talkSeconds, timed, days, ...counts }) => ({
  ...counts, average_duration: timed ? Math.round(talkSeconds / timed) : null,
});

function group(rows, by) {
  const map = new Map();
  for (const row of rows) {
    const k = key(row[by]);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  }
  return map;
}

/** Status changes to converted or lost in the period that still stand. */
async function outcomes(p, userIds) {
  const rows = await Activity.find({
    to: { $in: FINISHED }, createdAt: within(p), ...(userIds ? { by: { $in: userIds } } : {}),
  }).select('lead by to createdAt').lean();
  const still = new Map((await Lead.find({ _id: { $in: rows.map((r) => r.lead) } }).select('+telecalling').lean())
    .map((l) => [key(l._id), l.telecalling?.status]));
  return rows.filter((r) => still.get(key(r.lead)) === r.to);
}

const distinctLeads = (rows, to) => new Set(rows.filter((r) => r.to === to).map((r) => key(r.lead))).size;

/**
 * Figures for each of the given employees (with `user` populated).
 * Lead figures describe the leads handed to them during the period; call
 * figures are by call date; follow-up and conversion figures by their own date.
 */
async function forEmployees(employees, p, now = new Date()) {
  const ids = employees.map((e) => e._id);
  const userIds = employees.map((e) => e.user._id);
  const [assignments, calls, followUps, closedRows, lastActivity, lastCall] = await Promise.all([
    TelecallingAssignment.find({ to: { $in: ids }, createdAt: within(p) }).select('lead to').lean(),
    CallLog.find({ employee: { $in: ids }, calledAt: within(p), ...COUNTED }).select(CALL_FIELDS).lean(),
    FollowUp.find({ employee: { $in: ids }, $or: [{ state: 'scheduled' }, { closedAt: within(p) }] })
      .select('lead employee state dueAt closedAt').lean(),
    outcomes(p, userIds),
    Activity.aggregate([{ $match: { by: { $in: userIds } } }, { $group: { _id: '$by', at: { $max: '$createdAt' } } }]),
    CallLog.aggregate([{ $match: { employee: { $in: ids }, ...COUNTED } }, { $group: { _id: '$employee', at: { $max: '$calledAt' } } }]),
  ]);

  const cohortIds = [...new Set(assignments.map((a) => key(a.lead)))];
  const completedLeads = followUps.filter((f) => f.state === 'completed').map((f) => f.lead);
  const [leads, contacts] = await Promise.all([
    Lead.find({ _id: { $in: [...cohortIds, ...completedLeads] } }).select('+telecalling').lean(),
    CallLog.find({ employee: { $in: ids }, lead: { $in: cohortIds }, calledAt: { $lt: p.end }, ...COUNTED }).select(CALL_FIELDS).lean(),
  ]);
  const leadById = new Map(leads.map((l) => [key(l._id), l]));
  const by = {
    assignments: group(assignments, 'to'), calls: group(calls, 'employee'), followUps: group(followUps, 'employee'),
    closed: group(closedRows, 'by'), contacts: group(contacts, 'employee'),
  };
  const activityAt = new Map(lastActivity.map((r) => [key(r._id), r.at]));
  const callAt = new Map(lastCall.map((r) => [key(r._id), r.at]));

  return employees.map((e) => {
    const id = key(e._id);
    const cohort = [...new Set((by.assignments.get(id) || []).map((a) => key(a.lead)))].filter((l) => leadById.has(l));
    const spoken = new Map(); // lead → was any of it confirmed by the phone system
    for (const c of by.contacts.get(id) || []) {
      if (reached(c)) spoken.set(key(c.lead), spoken.get(key(c.lead)) || verified(c));
    }
    const contacted = cohort.filter((l) => spoken.has(l));
    const held = cohort.filter((l) => key(leadById.get(l).telecalling?.assignee) === id);
    const statuses = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const l of held) statuses[leadById.get(l).telecalling.status] += 1;

    const sum = emptyCalls();
    for (const c of by.calls.get(id) || []) addCall(sum, c);

    const follow = by.followUps.get(id) || [];
    const pending = follow.filter((f) => f.state === 'scheduled');
    const done = follow.filter((f) => f.state === 'completed');
    const followedUp = [...new Set(done.map((f) => key(f.lead)))];
    const closed = by.closed.get(key(e.user._id)) || [];

    const seen = [activityAt.get(key(e.user._id)), callAt.get(id), e.user.lastLoginAt].filter(Boolean);
    return {
      id,
      code: `TC-${id.slice(-6).toUpperCase()}`,
      name: e.user.name,
      employment_status: e.employmentStatus,
      activity_status: e.activityStatus,
      last_login_at: e.user.lastLoginAt || null,
      last_activity_at: seen.length ? new Date(Math.max(...seen.map(Number))) : null,
      assigned: cohort.length,
      contacted: contacted.length,
      phone_verified: contacted.filter((l) => spoken.get(l)).length,
      not_contacted: cohort.length - contacted.length,
      contact_rate: percent(contacted.length, cohort.length),
      moved_on: cohort.length - held.length,
      statuses,
      interested: statuses.interested,
      follow_up: statuses['follow-up'],
      site_visits: statuses['site-visit-requested'] + statuses['site-visit-scheduled'],
      converted: statuses.converted,
      lost: statuses.lost,
      // eligible: the period's leads still with this person
      conversion_rate: percent(statuses.converted, held.length),
      conversions_in_period: distinctLeads(closed, 'converted'),
      lost_in_period: distinctLeads(closed, 'lost'),
      calls: finishCalls(sum),
      trend: trend(sum, p),
      follow_ups: {
        upcoming: pending.filter((f) => f.dueAt >= now).length,
        overdue: pending.filter((f) => f.dueAt < now).length,
        completed: done.length,
        cancelled: follow.filter((f) => f.state === 'cancelled').length,
        conversion_rate: percent(followedUp.filter((l) => leadById.get(l)?.telecalling?.status === 'converted').length, followedUp.length),
      },
    };
  });
}

/** Where every lead that has reached the telecallers stands today. */
async function workflow() {
  const queued = { 'telecalling.status': { $exists: true } };
  const count = (more) => Lead.countDocuments({ ...queued, ...more });
  const at = (...statuses) => count({ 'telecalling.status': { $in: statuses } });
  const [received, stale, rejected, unassigned, inProgress, ready, reassigned, closed, unqueued] = await Promise.all([
    count({}),
    count({ 'telecalling.trigger': 'STALE_NO_FOLLOWUP' }),
    count({ 'telecalling.trigger': 'USER_REJECTED' }),
    count({ 'telecalling.status': { $nin: [...FINISHED, 'not-interested'] }, 'telecalling.assignee': null }),
    at('contacted', 'follow-up', 'interested', 'site-visit-requested', 'site-visit-scheduled'),
    at('ready-for-reassignment'),
    at('reassigned'),
    at('not-interested', 'converted', 'lost'),
    // turned down by a lister but never phoned, e.g. no consent to call
    Lead.countDocuments({ 'rejections.0': { $exists: true }, 'telecalling.status': { $exists: false } }),
  ]);
  return {
    received, stale, rejected, unassigned, in_progress: inProgress, awaiting_reassignment: ready,
    reassigned, closed, rejected_not_queued: unqueued,
  };
}

/** The whole team. `now` figures describe the queue as it stands today. */
async function overview(p, now = new Date()) {
  const queued = { 'telecalling.status': { $exists: true } };
  const open = { 'telecalling.status': { $exists: true, $nin: FINISHED } };
  const [active, assignments, calls, byStatus, unassigned, awaiting, pending, overdue, closed] = await Promise.all([
    TelecallingEmployee.countDocuments({ employmentStatus: 'active' }),
    TelecallingAssignment.find({ to: { $ne: null }, createdAt: within(p) }).select('lead').lean(),
    CallLog.find({ calledAt: within(p), ...COUNTED }).select(CALL_FIELDS).lean(),
    Lead.aggregate([{ $match: queued }, { $group: { _id: '$telecalling.status', n: { $sum: 1 } } }]),
    Lead.countDocuments({ ...open, 'telecalling.assignee': null }),
    Lead.countDocuments({ ...open, 'telecalling.lastContactedAt': null }),
    FollowUp.countDocuments({ state: 'scheduled' }),
    FollowUp.countDocuments({ state: 'scheduled', dueAt: { $lt: now } }),
    outcomes(p),
  ]);
  const cohort = [...new Set(assignments.map((a) => key(a.lead)))];
  const sum = emptyCalls();
  for (const c of calls) addCall(sum, c);
  const spoken = new Set();
  const earlier = await CallLog.find({ lead: { $in: cohort }, calledAt: { $lt: p.end }, ...COUNTED }).select(CALL_FIELDS).lean();
  for (const c of earlier) if (reached(c)) spoken.add(key(c.lead));
  const statuses = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const row of byStatus) statuses[row._id] = row.n;
  return {
    period: { from: p.from, to: p.to },
    workflow: await workflow(),
    now: {
      active_telecallers: active, unassigned, awaiting_first_contact: awaiting, interested: statuses.interested,
      pending_follow_ups: pending, overdue_follow_ups: overdue,
      site_visits_scheduled: statuses['site-visit-scheduled'], statuses,
    },
    in_period: {
      assigned: cohort.length,
      contacted: cohort.filter((l) => spoken.has(l)).length,
      converted: distinctLeads(closed, 'converted'),
      lost: distinctLeads(closed, 'lost'),
      calls: finishCalls(sum),
      trend: trend(sum, p),
    },
  };
}

/** The leads handed to one employee in the period, newest first, with what
 *  they did on each. */
async function employeeLeads(employee, p, { offset, limit }) {
  const [assigned] = await TelecallingAssignment.aggregate([
    { $match: { to: employee._id, createdAt: within(p) } },
    { $group: { _id: '$lead', at: { $max: '$createdAt' } } },
    { $sort: { at: -1, _id: -1 } },
    { $facet: { rows: [{ $skip: offset }, { $limit: limit }], total: [{ $count: 'n' }] } },
  ]);
  const ids = assigned.rows.map((r) => r._id);
  const [leads, calls, followUps, finished] = await Promise.all([
    Lead.find({ _id: { $in: ids } }).select('+telecalling').populate('property', 'title').populate('project', 'name').lean(),
    CallLog.find({ lead: { $in: ids }, employee: employee._id, ...COUNTED }).sort({ calledAt: -1 }).select(CALL_FIELDS).lean(),
    FollowUp.find({ lead: { $in: ids }, state: 'scheduled' }).select('lead dueAt').lean(),
    Activity.find({ lead: { $in: ids }, to: 'converted' }).sort({ createdAt: 1 }).select('lead createdAt').lean(),
  ]);
  const leadById = new Map(leads.map((l) => [key(l._id), l]));
  const callsBy = group(calls, 'lead');
  const next = new Map(followUps.map((f) => [key(f.lead), f.dueAt]));
  const convertedAt = new Map(finished.map((a) => [key(a.lead), a.createdAt]));
  const rows = assigned.rows.filter((r) => leadById.has(key(r._id))).map(({ _id, at }) => {
    const lead = leadById.get(key(_id));
    const made = callsBy.get(key(_id)) || [];
    const status = lead.telecalling?.status || null;
    return {
      id: key(_id),
      name: lead.name,
      phone: lead.phone,
      email: lead.email || null,
      about: lead.property?.title || lead.project?.name || null,
      source: lead.source,
      channel: lead.telecalling?.channel || null,
      assigned_at: at,
      status,
      still_assigned: key(lead.telecalling?.assignee) === key(employee._id),
      call_count: made.length,
      last_call_at: made[0]?.calledAt || null,
      last_disposition: made.find((c) => c.disposition)?.disposition || null,
      next_follow_up_at: next.get(key(_id)) || null,
      converted_at: status === 'converted' ? convertedAt.get(key(_id)) || null : null,
    };
  });
  return { rows, total: assigned.total[0]?.n || 0 };
}

/** What the person set their status to, and when. No durations are worked out:
 *  nothing records when someone simply walks away. */
const statusHistory = (employeeId, p) => StatusLog.find({ employee: employeeId, createdAt: within(p) })
  .sort({ createdAt: -1 }).limit(100).select('status createdAt').lean();

module.exports = { period, within, forEmployees, overview, employeeLeads, statusHistory, COUNTED };
