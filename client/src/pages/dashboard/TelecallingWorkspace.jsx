import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { LoadError, PageLoader } from '../../components/ui.jsx';
import { ACTIVITY_STATUS } from '../../utils/format.js';
import { dateTime, isPast } from './telecalling/common.jsx';
import LeadRow from './telecalling/LeadRow.jsx';

const SELECTABLE = ['available', 'busy', 'on-break', 'offline'];
const CARDS = [
  ['open', 'Open leads', 'leads'],
  ['untouched', 'Not yet worked', 'leads'],
  ['overdue', 'Overdue follow-ups', 'followups'],
  ['due_today', 'Due later today', 'followups'],
  ['calls_today', 'Calls recorded today', 'calls'],
  ['interested', 'Interested', 'leads'],
  ['converted', 'Converted', 'leads'],
];

export default function TelecallingWorkspace() {
  const toast = useToast();
  const [me, setMe] = useState(null);
  const [summary, setSummary] = useState(null);
  const [fresh, setFresh] = useState({ rows: [], total: 0 });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => Promise.all([
    api.get('/telecalling/me'), api.get('/telecalling/me/dashboard'),
    api.get('/telecalling/me/leads', { params: { status: 'assigned', limit: 10 } }),
  ])
    .then(([record, dashboard, leads]) => {
      setMe(record.data.data); setSummary(dashboard.data.data); setFresh({ rows: leads.data.data, total: leads.data.meta.total }); setError('');
    })
    .catch((e) => setError(errMsg(e))), []);
  useEffect(() => { load(); }, [load]);

  async function setActivity(activity_status) {
    setBusy(true);
    try {
      const { data } = await api.put('/telecalling/me/activity', { activity_status });
      setMe(data.data);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  if (error && !me) return <LoadError title="We could not open your workspace" message={error} onRetry={load} />;
  if (!me || !summary) return <PageLoader label="Opening your workspace…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <h2>My workspace</h2>
        <p className="muted small mt-1">
          {me.superfone_phone ? `Superfone number: ${me.superfone_phone}` : 'Your Superfone number is not set up yet. Ask your administrator.'}
        </p>
      </div>

      <div className="card card-p stack" style={{ gap: 10 }}>
        <span className="strong" id="activity-label">Your status: {ACTIVITY_STATUS[me.activity_status]}</span>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-labelledby="activity-label">
          {SELECTABLE.map((key) => (
            <button key={key} type="button" disabled={busy} aria-pressed={me.activity_status === key}
                    className={`btn btn-sm ${me.activity_status === key ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setActivity(key)}>
              {ACTIVITY_STATUS[key]}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
        {CARDS.map(([key, label, to]) => (
          <Link key={key} to={`/dashboard/telecalling/${to}`} className="card card-p" style={{ color: 'inherit', textDecoration: 'none' }}>
            <div style={{ fontSize: 28, fontWeight: 700 }}>{summary.counts[key]}</div>
            <div className="small muted">{label}</div>
          </Link>
        ))}
      </div>

      <section className="stack" style={{ gap: 10 }} aria-label="New assigned leads">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h3>New assigned leads ({fresh.total})</h3>
          <Link to="/dashboard/telecalling/leads" className="small strong">All my leads</Link>
        </div>
        {fresh.rows.length === 0 ? <p className="small muted">Nothing new waiting for you.</p>
          : fresh.rows.map((lead) => <LeadRow key={lead.id} lead={lead} />)}
      </section>

      <div className="card card-p stack" style={{ gap: 10 }}>
        <h3>Next follow-ups</h3>
        {summary.next_followups.length === 0 ? <p className="small muted">None scheduled.</p> : summary.next_followups.map((f) => (
          <Link key={f.id} to={`/dashboard/telecalling/leads/${f.lead.id}`} className="row-between" style={{ flexWrap: 'wrap', gap: 8, color: 'inherit' }}>
            <span className="small strong">{f.lead.name}</span>
            <span className="small">{isPast(f.due_at) ? 'Overdue: ' : ''}{dateTime(f.due_at)}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
