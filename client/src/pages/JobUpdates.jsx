import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { Empty, LoadError, SkeletonGrid } from '../components/ui.jsx';
import { Briefcase, Calendar, Check, MapPin } from '../components/Icons.jsx';
import { initials, shortDate, timeAgo } from '../utils/format.js';
import { dateTime } from '../utils/jobs.js';

// What the candidate is told, in their words (the employer's own wording is "Contacted" etc.)
const UPDATE = {
  new: { label: 'Application sent', cls: 'badge-blue', tone: 'info', text: 'The employer has received your application.' },
  viewed: { label: 'Under review', cls: 'badge-outline', tone: 'info', text: 'The employer has opened your application.' },
  contacted: { label: 'Contacted', cls: 'badge-amber', tone: 'warn', text: 'The employer has been in touch or is about to contact you. Keep your phone handy.' },
  shortlisted: { label: 'Shortlisted', cls: 'badge-brand', tone: 'good', text: 'Good news — you are on the employer\'s shortlist.' },
  interview_scheduled: { label: 'Interview scheduled', cls: 'badge-gold', tone: 'warn', text: 'An interview has been arranged for you.' },
  hired: { label: 'Selected', cls: 'badge-green', tone: 'good', text: 'Congratulations — you have been selected for this role.' },
  rejected: { label: 'Not selected', cls: 'badge-red', tone: 'bad', text: 'The employer has decided not to move ahead with this application.' },
};
// the five stages the tracker shows, and which status counts as reaching each
const STAGES = ['Applied', 'Reviewed', 'Shortlisted', 'Interview', 'Selected'];
const REACH = { new: 0, viewed: 1, contacted: 1, shortlisted: 2, interview_scheduled: 3, hired: 4 };
const IN_PROGRESS = ['viewed', 'contacted', 'shortlisted', 'interview_scheduled'];

const TABS = [
  ['all', 'All', () => true],
  ['progress', 'In progress', (a) => ['new', ...IN_PROGRESS].includes(a.status)],
  ['interview', 'Interviews', (a) => a.status === 'interview_scheduled'],
  ['hired', 'Selected', (a) => a.status === 'hired'],
  ['rejected', 'Not selected', (a) => a.status === 'rejected'],
];

/** How far the application got: the highest stage it ever reached, even if it later ended in a rejection. */
const reached = (a) => Math.max(0, ...a.statusHistory.map((h) => REACH[h.status] ?? 0), REACH[a.status] ?? 0);

function Tracker({ a }) {
  const at = reached(a);
  const rejected = a.status === 'rejected';
  return (
    <ol className={`jt ${rejected ? 'is-rejected' : ''}`} aria-label="Application progress">
      {STAGES.map((label, i) => {
        const state = i < at ? 'done' : i === at ? (rejected ? 'stop' : 'now') : '';
        return (
          <li key={label} className={state} aria-current={state === 'now' ? 'step' : undefined}>
            <span className="jt-dot" aria-hidden="true">{state === 'done' || (state === 'now' && a.status === 'hired') ? <Check /> : state === 'stop' ? '✕' : i + 1}</span>
            <span className="jt-label">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Card({ a }) {
  const u = UPDATE[a.status] || UPDATE.new;
  const name = a.job.companyName || a.job.title;
  return (
    <article className={`card ju-card tone-${u.tone}`}>
      <div className="ju-top">
        <span className="ju-avatar" aria-hidden="true">{initials(name)}</span>
        <div className="ju-title">
          <h3>{a.job.slug ? <Link to={`/jobs/${a.job.slug}`}>{a.job.title}</Link> : a.job.title}</h3>
          <p className="muted small ju-meta"><span>{a.job.companyName}</span>{a.job.city && <span className="ju-loc"><MapPin /> {a.job.city}</span>}</p>
          <p className="tiny muted">Applied {timeAgo(a.appliedAt)}</p>
        </div>
        <span className={`badge ${u.cls} ju-status`}>{u.label}</span>
      </div>

      <Tracker a={a} />

      <div className={`ju-note tone-${u.tone}`}>
        <p>{u.text}</p>
        {a.status === 'interview_scheduled' && a.interviewAt && (
          <p className="ju-interview"><Calendar /> <b>{dateTime(a.interviewAt)}</b>{a.interviewNote ? <span> — {a.interviewNote}</span> : null}</p>
        )}
      </div>

      <div className="ju-foot">
        <details className="ju-history">
          <summary>Activity ({a.statusHistory.length})</summary>
          <ol>
            {[...a.statusHistory].reverse().map((h, i) => (
              <li key={i}><span className="ju-dot" aria-hidden="true" /><b>{(UPDATE[h.status] || UPDATE.new).label}</b><span className="tiny muted">{dateTime(h.at)}</span></li>
            ))}
          </ol>
        </details>
        {a.job.slug && a.job.state === 'published' ? <Link to={`/jobs/${a.job.slug}`} className="btn btn-sm btn-outline">View job</Link> : <span className="tiny muted">This role is no longer taking applications</span>}
      </div>
    </article>
  );
}

export default function JobUpdates() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const [tab, setTab] = useState('all');

  const load = useCallback(() => {
    setFailed('');
    return api.get('/jobs/my-applications', { params: { limit: 50 } }).then((r) => setData(r.data))
      .catch((e) => setFailed(errMsg(e, 'Your job updates could not be loaded')));
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = data?.data || [];
  const counts = useMemo(() => Object.fromEntries(TABS.map(([k, , f]) => [k, rows.filter(f).length])), [rows]);
  const shown = rows.filter((TABS.find(([k]) => k === tab) || TABS[0])[2]);

  return (
    <div className="ju-page">
      <section className="ju-hero">
        <div className="container">
          <h1>My job updates</h1>
          <p>Track every application and hear what the employer says — all in one place.</p>
          {data && rows.length > 0 && (
            <div className="ju-stats">
              <div><b>{rows.length}</b><span>Applied</span></div>
              <div><b>{counts.progress}</b><span>In progress</span></div>
              <div><b>{counts.interview}</b><span>Interviews</span></div>
              <div><b>{counts.hired}</b><span>Selected</span></div>
            </div>
          )}
        </div>
      </section>

      <div className="container ju-body">
        {failed ? <LoadError message={failed} onRetry={load} />
          : !data ? <SkeletonGrid count={3} cols="g-1" />
            : rows.length === 0 ? (
              <Empty icon={Briefcase} title="No job applications yet" action={<Link to="/jobs" className="btn btn-primary">Browse jobs</Link>}>
                Apply for a job and every update from the employer appears here.
              </Empty>
            ) : (
              <>
                <div className="tabs ju-tabs" role="tablist" aria-label="Filter applications">
                  {TABS.map(([k, label]) => (
                    <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                      {label} <span className="ju-count">{counts[k]}</span>
                    </button>
                  ))}
                </div>
                {shown.length === 0 ? <Empty icon={Briefcase} title="Nothing here yet">No applications in this group.</Empty>
                  : <div className="ju-list">{shown.map((a) => <Card key={a.id} a={a} />)}</div>}
                <p className="tiny muted" style={{ textAlign: 'center', marginTop: 14 }}>Latest update {rows[0] ? shortDate(rows[0].appliedAt) : ''} · showing up to 50 applications</p>
              </>
            )}
      </div>
    </div>
  );
}
