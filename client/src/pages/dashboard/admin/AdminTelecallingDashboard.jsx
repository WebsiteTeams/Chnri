import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import { Users, Search } from '../../../components/Icons.jsx';
import { timeAgo, EMPLOYMENT_STATUS, ACTIVITY_STATUS } from '../../../utils/format.js';
import { Stats, PeriodFilter, CallTrend, defaultPeriod, rate, talk } from '../telecalling/figures.jsx';
import TelecallingTabs from './TelecallingTabs.jsx';
import TelecallingExport from './TelecallingExport.jsx';

const PAGE_SIZE = 20;
const REPORTS = [
  ['team', 'Team performance'], ['status', 'Lead status breakdown'], ['calls', 'Call history'],
  ['followups', 'Follow-ups'], ['conversions', 'Conversions'],
];

// [heading, sort key (if sortable), cell]
const COLUMNS = [
  ['Employment', null, (r) => <span className={`badge ${EMPLOYMENT_STATUS[r.employment_status].cls}`}>{EMPLOYMENT_STATUS[r.employment_status].label}</span>],
  ['Activity', null, (r) => ACTIVITY_STATUS[r.activity_status]],
  ['Assigned', 'assigned', (r) => r.assigned],
  ['Contacted', 'contacted', (r) => r.contacted],
  ['Not contacted', null, (r) => r.not_contacted],
  ['Interested', 'interested', (r) => r.interested],
  ['Follow-up', null, (r) => r.follow_up],
  ['Site visits', null, (r) => r.site_visits],
  ['Converted', 'converted', (r) => r.converted],
  ['Lost', null, (r) => r.lost],
  ['Reassigned', null, (r) => r.statuses.reassigned],
  ['Follow-ups done', null, (r) => r.follow_ups.completed],
  ['Overdue', 'overdue', (r) => r.follow_ups.overdue],
  ['Total calls', 'calls', (r) => r.calls.total],
  ['Answered', 'answered', (r) => r.calls.answered],
  ['Unanswered', null, (r) => r.calls.unanswered],
  ['Average call', null, (r) => talk(r.calls.average_duration)],
  ['Conversion rate', 'conversion_rate', (r) => rate(r.conversion_rate)],
  ['Last activity', 'last_activity', (r) => (r.last_activity_at ? timeAgo(r.last_activity_at) : 'Never')],
];

function SortHeading({ label, sortKey, order, onSort }) {
  if (!sortKey) return <th className="nowrap">{label}</th>;
  const on = order.sort === sortKey;
  return (
    <th className="nowrap" aria-sort={on ? (order.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }}
              onClick={() => onSort({ sort: sortKey, dir: on ? (order.dir === 'asc' ? 'desc' : 'asc') : sortKey === 'name' ? 'asc' : 'desc' })}>
        {label}{on ? (order.dir === 'asc' ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );
}

export default function AdminTelecallingDashboard() {
  const [period, setPeriod] = useState(defaultPeriod);
  const [team, setTeam] = useState(null);
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [order, setOrder] = useState({ sort: 'name', dir: 'asc' });
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const loadTeam = useCallback(() => api.get('/telecalling/overview', { params: period })
    .then((r) => { setTeam(r.data.data); setError(''); })
    .catch((e) => setError(errMsg(e))), [period]);
  useEffect(() => { loadTeam(); }, [loadTeam]);

  const loadRows = useCallback(() => api
    .get('/telecalling/performance', { params: { ...period, ...order, page, limit: PAGE_SIZE, q: q || undefined, status: status || undefined } })
    .then((r) => { setRows(r.data.data); setTotal(r.data.meta.total); setError(''); })
    .catch((e) => setError(errMsg(e))), [period, order, page, q, status]);
  useEffect(() => { loadRows(); }, [loadRows]);

  const choose = (setter) => (value) => { setPage(1); setter(value); };
  const retry = () => { loadTeam(); loadRows(); };

  if (error && (!team || !rows)) return <LoadError title="We could not load the performance figures" message={error} onRetry={retry} />;
  if (!team || !rows) return <PageLoader label="Adding up the team’s figures…" />;

  const now = team.now;
  const during = team.in_period;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <TelecallingTabs />
      <div>
        <h2>Telecalling performance</h2>
        <p className="muted small mt-1">Every figure comes from recorded assignments, calls and follow-ups.</p>
      </div>
      <PeriodFilter value={period} onChange={choose(setPeriod)} />
      {error && <Notice type="err">{error}</Notice>}

      <Stats title="Lead workflow" hint="Every lead that has reached the telecallers."
             items={[
               ['Total received', team.workflow.received],
               ['No follow-up for 15 days', team.workflow.stale],
               ['Rejected by users', team.workflow.rejected],
               ['Waiting for a telecaller', team.workflow.unassigned],
               ['In progress', team.workflow.in_progress],
               ['Awaiting reassignment', team.workflow.awaiting_reassignment],
               ['Reassigned', team.workflow.reassigned],
               ['Not interested or closed', team.workflow.closed],
               ['Rejected, not queued', team.workflow.rejected_not_queued, 'no consent to call, or closed'],
             ]} />
      <Stats title="Right now" hint="The queue as it stands, whatever period is chosen."
             items={[
               ['Active telecallers', now.active_telecallers],
               ['Unassigned leads', now.unassigned],
               ['Awaiting first contact', now.awaiting_first_contact],
               ['Interested customers', now.interested],
               ['Pending follow-ups', now.pending_follow_ups],
               ['Overdue follow-ups', now.overdue_follow_ups],
               ['Site visits scheduled', now.site_visits_scheduled],
             ]} />
      <Stats title="In this period"
             items={[
               ['Assigned leads', during.assigned],
               ['Contacted leads', during.contacted],
               ['Converted leads', during.converted],
               ['Lost leads', during.lost],
               ['Incoming calls', during.calls.incoming],
               ['Outgoing calls', during.calls.outgoing],
               ['Answered calls', during.calls.answered],
               ['Missed or unanswered', during.calls.unanswered],
               ['Direction not known', during.calls.direction_unknown, 'recorded by hand'],
             ]} />
      <div className="card card-p stack" style={{ gap: 10 }}>
        <h3>Calls by day</h3>
        <CallTrend trend={during.trend} />
      </div>

      <section className="stack" style={{ gap: 10 }}>
        <h3>By employee ({total})</h3>
        <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); choose(setQ)(search.trim()); }}>
          <div className="input-icon" style={{ flex: 1, minWidth: 220 }}>
            <Search />
            <input className="input" aria-label="Search employees" placeholder="Search by name, email or phone"
                   value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="input" aria-label="Employment status" style={{ width: 'auto' }} value={status}
                  onChange={(e) => choose(setStatus)(e.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(EMPLOYMENT_STATUS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
          </select>
          <button className="btn btn-outline">Search</button>
        </form>
        {rows.length === 0 ? (
          <Empty icon={Users} title={q || status ? 'No employees match' : 'No telecallers yet'}>
            {q || status ? 'Try a different search or status.' : 'Add telecallers on the Team tab.'}
          </Empty>
        ) : (
          <div className="card table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <SortHeading label="Employee" sortKey="name" order={order} onSort={choose(setOrder)} />
                  {COLUMNS.map(([label, key]) => <SortHeading key={label} label={label} sortKey={key} order={order} onSort={choose(setOrder)} />)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap">
                      <Link to={`/dashboard/admin/telecalling/employees/${r.id}`} className="nm">{r.name}</Link>
                      <div className="tiny muted">{r.code}</div>
                    </td>
                    {COLUMNS.map(([label, , cell]) => <td key={label} className="small nowrap">{cell(r)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} pages={Math.ceil(total / PAGE_SIZE)} onChange={setPage} />
      </section>

      <div className="card card-p stack" style={{ gap: 10 }}>
        <h3>Export</h3>
        <p className="tiny muted">Uses the period chosen above. The files hold customer details, and each download is recorded.</p>
        <TelecallingExport reports={REPORTS} period={period} />
      </div>
    </div>
  );
}
