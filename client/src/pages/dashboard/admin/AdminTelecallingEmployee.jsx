import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, Modal, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import { Inbox } from '../../../components/Icons.jsx';
import { EMPLOYMENT_STATUS, ACTIVITY_STATUS, CHANNEL_LABEL, DISPOSITION_LABEL } from '../../../utils/format.js';
import { StatusBadge, dateTime } from '../telecalling/common.jsx';
import { PerformanceView, PeriodFilter, defaultPeriod } from '../telecalling/figures.jsx';
import TelecallingTabs from './TelecallingTabs.jsx';
import TelecallingExport from './TelecallingExport.jsx';
import { CallList } from './TelecallingCalls.jsx';

const PAGE_SIZE = 20;
const REPORTS = [
  ['employee', 'This employee’s performance'], ['calls', 'Their call history'], ['followups', 'Their follow-ups'], ['conversions', 'Their conversions'],
];

/** Everything recorded about one lead. */
function LeadHistory({ lead, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const get = (what) => api.get(`/telecalling/leads/${lead.id}/${what}`).then((r) => r.data.data);
    Promise.all([get('calls'), get('activity'), get('followups'), get('history')])
      .then(([calls, activity, followUps, assignments]) => setData({ calls, activity, followUps, assignments }))
      .catch((e) => setError(errMsg(e)));
  }, [lead.id]);

  return (
    <Modal title={`${lead.name} — history`} onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Close</button>}>
      {error && <Notice type="err">{error}</Notice>}
      {!data && !error && <PageLoader label="Loading the history…" />}
      {data && (
        <div className="stack" style={{ gap: 14 }}>
          <h4>Calls</h4>
          <CallList calls={data.calls} empty="No calls." />
          <h4>Notes and status changes</h4>
          {data.activity.length === 0 && <p className="small muted">Nothing yet.</p>}
          {data.activity.map((a) => (
            <div key={a.id} className="small"><b>{a.text}</b><div className="tiny muted">{a.by || 'System'} · {dateTime(a.at)}</div></div>
          ))}
          <h4>Follow-ups</h4>
          {data.followUps.length === 0 && <p className="small muted">None.</p>}
          {data.followUps.map((f) => (
            <div key={f.id} className="small">{dateTime(f.due_at)} · {f.state}{f.note ? ` · ${f.note}` : ''}</div>
          ))}
          <h4>Assignment history</h4>
          {data.assignments.map((a) => (
            <div key={a.id} className="small">{a.from || 'Queue'} → {a.to || 'Queue'}<div className="tiny muted">{a.by || 'System'} · {dateTime(a.at)}{a.reason ? ` · ${a.reason}` : ''}</div></div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function Leads({ employeeId, period }) {
  const [state, setState] = useState({ rows: null, total: 0, error: '' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  useEffect(() => { setPage(1); }, [period]);
  const load = useCallback(() => api.get(`/telecalling/employees/${employeeId}/leads`, { params: { ...period, page, limit: PAGE_SIZE } })
    .then((r) => setState({ rows: r.data.data, total: r.data.meta.total, error: '' }))
    .catch((e) => setState((s) => ({ ...s, error: errMsg(e) }))), [employeeId, period, page]);
  useEffect(() => { load(); }, [load]);

  if (state.error) return <LoadError title="We could not load the leads" message={state.error} onRetry={load} />;
  if (state.rows === null) return <PageLoader label="Loading the leads…" />;
  return (
    <section className="stack" style={{ gap: 10 }}>
      <h3>Leads handed over in this period ({state.total})</h3>
      {state.rows.length === 0 ? <Empty icon={Inbox} title="No leads in this period" /> : (
        <div className="card table-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Customer</th><th>Property</th><th>Source</th><th>Assigned</th><th>Status</th><th>Calls</th><th>Last call</th><th>Next follow-up</th><th>Converted</th><th>History</th></tr>
            </thead>
            <tbody>
              {state.rows.map((l) => (
                <tr key={l.id}>
                  <td className="nowrap"><div className="nm">{l.name}</div><div className="tiny muted">{l.phone}{l.email ? ` · ${l.email}` : ''}</div></td>
                  <td className="small">{l.about || 'General enquiry'}</td>
                  <td className="small">{CHANNEL_LABEL[l.channel] || l.source}</td>
                  <td className="small nowrap">{dateTime(l.assigned_at)}</td>
                  <td>{l.status && <StatusBadge status={l.status} />}{!l.still_assigned && <div className="tiny muted">No longer theirs</div>}</td>
                  <td className="small">{l.call_count}</td>
                  <td className="small nowrap">{l.last_call_at ? dateTime(l.last_call_at) : '—'}<div className="tiny muted">{DISPOSITION_LABEL[l.last_disposition]}</div></td>
                  <td className="small nowrap">{l.next_follow_up_at ? dateTime(l.next_follow_up_at) : '—'}</td>
                  <td className="small nowrap">{l.converted_at ? dateTime(l.converted_at) : '—'}</td>
                  <td><button type="button" className="btn btn-xs btn-outline" aria-label={`History of ${l.name}`} onClick={() => setOpen(l)}>View</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pages={Math.ceil(state.total / PAGE_SIZE)} onChange={setPage} />
      {open && <LeadHistory lead={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

export default function AdminTelecallingEmployee() {
  const { employeeId } = useParams();
  const [period, setPeriod] = useState(defaultPeriod);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api.get(`/telecalling/employees/${employeeId}/performance`, { params: period })
    .then((r) => { setData(r.data.data); setError(''); })
    .catch((e) => setError(errMsg(e))), [employeeId, period]);
  useEffect(() => { load(); }, [load]);

  if (error && !data) return <LoadError title="We could not load this employee" message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading the employee…" />;
  const employment = EMPLOYMENT_STATUS[data.employment_status];

  return (
    <div className="stack" style={{ gap: 20 }}>
      <TelecallingTabs />
      <div>
        <Link to="/dashboard/admin/telecalling" className="small">← All employees</Link>
        <h2>{data.name}</h2>
        <p className="muted small mt-1">
          {data.code} · {data.email} · {data.phone} · joined {new Date(data.joined_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
        </p>
        <p className="small mt-1">
          <span className={`badge ${employment.cls}`}>{employment.label}</span>{' '}
          {ACTIVITY_STATUS[data.activity_status]} · last active {data.last_activity_at ? dateTime(data.last_activity_at) : 'never'}
        </p>
      </div>
      <PeriodFilter value={period} onChange={setPeriod} />
      {error && <Notice type="err">{error}</Notice>}
      <PerformanceView p={data} />
      <Leads employeeId={employeeId} period={period} />

      <div className="card card-p stack" style={{ gap: 10 }}>
        <h3>Activity</h3>
        <p className="tiny muted">
          Status changes the employee made, in this period. Time spent in each status is not shown: nothing records when someone simply stops.
        </p>
        <p className="small">Last sign-in: {data.last_login_at ? dateTime(data.last_login_at) : 'never'}</p>
        {data.status_history.length === 0 ? <p className="small muted">No status changes in this period.</p> : (
          <ul className="stack" style={{ gap: 2, maxHeight: 220, overflowY: 'auto' }}>
            {data.status_history.map((s) => <li key={`${s.at}-${s.status}`} className="small">{ACTIVITY_STATUS[s.status]} · {dateTime(s.at)}</li>)}
          </ul>
        )}
        <h4>Account history</h4>
        {data.account_history.length === 0 ? <p className="small muted">Nothing recorded.</p> : (
          <ul className="stack" style={{ gap: 2, maxHeight: 220, overflowY: 'auto' }}>
            {data.account_history.map((a) => (
              <li key={`${a.at}-${a.action}`} className="small">{a.action} · {a.by || 'System'} · {dateTime(a.at)}{a.reason ? ` · ${a.reason}` : ''}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="card card-p stack" style={{ gap: 10 }}>
        <h3>Export</h3>
        <TelecallingExport reports={REPORTS} period={period} employeeId={employeeId} />
      </div>
    </div>
  );
}
