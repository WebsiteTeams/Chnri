import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, LoadError, Modal, Notice, Pagination, SkeletonGrid } from '../../../components/ui.jsx';
import { Briefcase, Edit, Eye, Pause, Plus, Search, Trash, Users } from '../../../components/Icons.jsx';
import { shortDate } from '../../../utils/format.js';
import { JOB_STATE, JOB_TYPE, WORK_MODE, locationText, salaryText } from '../../../utils/jobs.js';

const TABS = [['', 'All'], ['published', 'Published'], ['paused', 'Paused'], ['closed', 'Closed'], ['expired', 'Expired'], ['draft', 'Drafts']];

function Stat({ label, value, tone }) {
  return (
    <div className="card kpi">
      <b style={tone ? { color: tone } : undefined}>{value ?? '–'}</b>
      <span>{label}</span>
    </div>
  );
}

export default function MyJobs() {
  const toast = useToast();
  const [summary, setSummary] = useState(null);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const [tab, setTab] = useState('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [archived, setArchived] = useState(false);
  const [confirm, setConfirm] = useState(null); // { kind, job }
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setFailed('');
    return Promise.all([
      api.get('/jobs/summary').then((r) => r.data),
      api.get('/jobs/my-requirements', { params: { status: tab || undefined, q: query || undefined, page, limit: 10, archived: archived || undefined } }).then((r) => r.data),
    ]).then(([s, d]) => { setSummary(s); setData(d); })
      .catch((e) => setFailed(errMsg(e, 'Your requirements could not be loaded')));
  }, [tab, query, page, archived]);
  useEffect(() => { setData(null); load(); }, [load]);

  async function run() {
    const { kind, job } = confirm;
    setBusy(true);
    try {
      if (kind === 'delete') {
        const { data: r } = await api.delete(`/jobs/${job.id}`);
        toast.success(r.archived ? 'Archived. Its applications are kept.' : 'Requirement deleted');
      } else {
        await api.patch(`/jobs/${job.id}/status`, { status: kind });
        toast.success({ paused: 'Paused — hidden from candidates', published: 'Published', closed: 'Closed' }[kind]);
      }
      setConfirm(null);
      await load();
    } catch (e) { toast.error(errMsg(e)); setConfirm(null); } finally { setBusy(false); }
  }

  const question = confirm && ({
    delete: confirm.job.totalApplications > 0
      ? { title: 'Archive this requirement?', text: `It has ${confirm.job.totalApplications} application${confirm.job.totalApplications === 1 ? '' : 's'}. It is removed from the public site and closed, but every application stays in your records.`, action: 'Archive', danger: true }
      : { title: 'Delete this requirement?', text: 'It has no applications, so it is removed completely.', action: 'Delete', danger: true },
    paused: { title: 'Pause hiring?', text: 'The role is hidden from candidates and stops taking applications until you resume it.', action: 'Pause' },
    closed: { title: 'Close this requirement?', text: 'Candidates can no longer apply. You keep every application and can reopen it later.', action: 'Close' },
    published: { title: confirm.job.status === 'draft' ? 'Publish this requirement?' : 'Resume hiring?', text: 'The role goes live on the Jobs page straight away.', action: confirm.job.status === 'draft' ? 'Publish' : 'Resume' },
  }[confirm.kind]);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 className="job-h">My requirements</h2>
          <p className="muted small mt-1">Roles you have posted. They go live the moment you publish — no approval step.</p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <Link to="/dashboard/jobs/applications" className="btn btn-outline"><Users /> All applications</Link>
          <Link to="/dashboard/jobs/new" className="btn btn-primary"><Plus /> Post a requirement</Link>
        </div>
      </div>

      <div className="kpi-grid job-kpis">
        <Stat label="Total requirements" value={summary?.totalRequirements} />
        <Stat label="Active now" value={summary?.activeRequirements} tone="var(--green)" />
        <Stat label="Total applicants" value={summary?.totalApplicants} />
        <Stat label="New applications" value={summary?.newApplications} tone="var(--blue)" />
        <Stat label="Shortlisted" value={summary?.shortlisted} />
        <Stat label="Hired" value={summary?.hired} tone="var(--green)" />
      </div>

      <div className="card card-p">
        <div className="row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div className="tabs" role="tablist" aria-label="Requirement status">
            {TABS.map(([v, l]) => (
              <button key={v} type="button" role="tab" aria-selected={tab === v && !archived} className={tab === v && !archived ? 'on' : ''}
                      onClick={() => { setTab(v); setArchived(false); setPage(1); }}>{l}</button>
            ))}
            <button type="button" role="tab" aria-selected={archived} className={archived ? 'on' : ''} onClick={() => { setArchived(true); setTab(''); setPage(1); }}>Archived</button>
          </div>
          <form className="input-icon" style={{ flex: '1 1 220px', maxWidth: 320 }} onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(1); }} role="search">
            <Search />
            <input className="input" placeholder="Search by title…" aria-label="Search your requirements" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) { setQuery(''); setPage(1); } }} />
          </form>
        </div>
      </div>

      {failed ? <LoadError message={failed} onRetry={load} />
        : !data ? <SkeletonGrid count={3} cols="g-2" />
          : data.data.length === 0 ? (
            <Empty icon={Briefcase} title={archived ? 'Nothing archived' : query || tab ? 'No requirements match' : 'You have not posted a requirement yet'}
                   action={!archived && !query && !tab ? <Link to="/dashboard/jobs/new" className="btn btn-primary"><Plus /> Post your first requirement</Link> : null}>
              {!archived && !query && !tab ? 'Hiring an agent, site engineer or telecaller? Post it here and applicants reach you directly.' : 'Try another filter.'}
            </Empty>
          ) : (
            <div className="stack" style={{ gap: 14 }}>
              {data.data.map((j) => {
                const [label, cls] = JOB_STATE[j.state] || JOB_STATE.draft;
                const live = j.state === 'published';
                return (
                  <article key={j.id} className="card card-p job-row">
                    <div className="job-row-main">
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <h3 className="job-clamp"><Link to={j.state === 'draft' ? `/dashboard/jobs/${j.id}/edit` : `/jobs/${j.slug}?preview=true`}>{j.title}</Link></h3>
                        <span className={`badge ${cls}`}>{label}</span>
                        {j.counts.new > 0 && <span className="badge badge-blue">{j.counts.new} new</span>}
                      </div>
                      <p className="tiny muted">{j.category} · {JOB_TYPE[j.jobType]} · {WORK_MODE[j.workMode]} · {locationText(j)}</p>
                      <p className="small">{salaryText(j)} · {j.vacancies} opening{j.vacancies === 1 ? '' : 's'}</p>
                      <p className="tiny muted">Posted {shortDate(j.publishedAt || j.createdAt)}{j.applicationDeadline ? ` · Deadline ${shortDate(j.applicationDeadline)}` : ''}</p>
                      {j.suspension && <Notice type="err">Suspended by RNI: {j.suspension.reason || 'policy review'}. Contact support if you think this is a mistake.</Notice>}
                    </div>
                    <div className="job-row-stats" aria-label="Applications">
                      <div><b>{j.totalApplications}</b><span>Applicants</span></div>
                      <div><b>{j.counts.shortlisted || 0}</b><span>Shortlisted</span></div>
                      <div><b>{j.counts.hired || 0}</b><span>Hired</span></div>
                    </div>
                    <div className="row job-row-actions">
                      <Link to={`/dashboard/jobs/${j.id}/applications`} className="btn btn-xs btn-dark"><Users /> Applicants</Link>
                      {!archived && !j.suspension && <Link to={`/dashboard/jobs/${j.id}/edit`} className="btn btn-xs btn-outline"><Edit /> Edit</Link>}
                      {live && <Link to={`/jobs/${j.slug}`} className="btn btn-xs btn-outline"><Eye /> View</Link>}
                      {!archived && !j.suspension && (j.state === 'published') && <button type="button" className="btn btn-xs btn-outline" onClick={() => setConfirm({ kind: 'paused', job: j })}><Pause /> Pause</button>}
                      {!archived && !j.suspension && ['paused', 'closed', 'draft'].includes(j.state) && <button type="button" className="btn btn-xs btn-outline" onClick={() => setConfirm({ kind: 'published', job: j })}>{j.state === 'draft' ? 'Publish' : j.state === 'closed' ? 'Reopen' : 'Resume'}</button>}
                      {!archived && !j.suspension && ['published', 'paused', 'expired'].includes(j.state) && <button type="button" className="btn btn-xs btn-outline" onClick={() => setConfirm({ kind: 'closed', job: j })}>Close</button>}
                      {!archived && !j.suspension && <button type="button" className="btn btn-xs btn-danger" onClick={() => setConfirm({ kind: 'delete', job: j })}><Trash /> {j.totalApplications > 0 ? 'Archive' : 'Delete'}</button>}
                    </div>
                  </article>
                );
              })}
              <Pagination page={data.page} pages={data.pages} onChange={setPage} />
            </div>
          )}

      {confirm && (
        <Modal title={question.title} onClose={() => setConfirm(null)}
               footer={(
                 <>
                   <button type="button" className="btn btn-outline" onClick={() => setConfirm(null)}>Cancel</button>
                   <button type="button" className={`btn ${question.danger ? 'btn-danger' : 'btn-dark'}`} onClick={run} disabled={busy}>{busy ? <span className="spinner" /> : question.action}</button>
                 </>
               )}>
          <p><b>{confirm.job.title}</b></p>
          <p className="small muted mt-1">{question.text}</p>
        </Modal>
      )}
    </div>
  );
}
