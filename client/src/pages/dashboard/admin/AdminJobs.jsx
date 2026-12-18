import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, Pagination, SkeletonGrid } from '../../../components/ui.jsx';
import { Briefcase, Eye, Search } from '../../../components/Icons.jsx';
import { shortDate } from '../../../utils/format.js';
import { CATEGORIES, JOB_STATE, dateTime } from '../../../utils/jobs.js';

const STATES = [['', 'All'], ['published', 'Live'], ['paused', 'Paused'], ['closed', 'Closed'], ['expired', 'Expired'], ['draft', 'Drafts'], ['suspended', 'Suspended']];
const REASON = { spam: 'Spam', misleading: 'Misleading', fraud: 'Fraud', discriminatory: 'Discriminatory', inappropriate: 'Inappropriate', other: 'Other' };

function Stat({ label, value }) { return <div className="card kpi"><b>{value ?? '–'}</b><span>{label}</span></div>; }

function Review({ id, onClose, onChanged }) {
  const toast = useToast();
  const [j, setJ] = useState(null);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`/admin/jobs/${id}`).then((r) => setJ(r.data.data)).catch((e) => setError(errMsg(e))), [id]);
  useEffect(() => { load(); }, [load]);

  async function act(kind) {
    if (kind === 'suspend' && reason.trim().length < 5) { toast.error('Give a reason of at least 5 characters — the owner sees it.'); return; }
    setBusy(true);
    try {
      await api.post(`/admin/jobs/${id}/${kind}`, { reason: reason.trim() || undefined });
      toast.success(kind === 'suspend' ? 'Suspended — hidden from the public' : 'Restored');
      setReason(''); await load(); onChanged();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  async function closeReport(rid, status) {
    try { await api.patch(`/admin/jobs/reports/${rid}`, { status }); await load(); onChanged(); } catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <Modal title={j?.title || 'Requirement'} onClose={onClose}>
      {error ? <Notice type="err">{error}</Notice> : !j ? <div className="skel" style={{ height: 200 }} /> : (
        <div className="stack" style={{ gap: 16 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className={`badge ${(JOB_STATE[j.state] || JOB_STATE.draft)[1]}`}>{(JOB_STATE[j.state] || JOB_STATE.draft)[0]}</span>
            <span className="muted small">{j.category} · {j.city} · {j.totalApplications} application{j.totalApplications === 1 ? '' : 's'}</span>
          </div>
          <p className="small">Posted by <b>{j.owner?.companyName || j.owner?.name}</b> ({j.owner?.role}) · Published {shortDate(j.publishedAt)}</p>
          <p className="job-pre small">{j.description}</p>
          <p className="tiny muted">Applicant details are private to the employer and are not part of moderation.</p>

          {j.reports.length > 0 && (
            <div>
              <h4>Reports</h4>
              <ul className="job-history">
                {j.reports.map((r) => (
                  <li key={r.id}>
                    <b>{REASON[r.reason]}</b> <span className="tiny muted">{dateTime(r.createdAt)} · {r.status}</span>
                    {r.details && <div className="small">{r.details}</div>}
                    {r.status === 'open' && (
                      <div className="row" style={{ gap: 6, marginTop: 4 }}>
                        <button type="button" className="btn btn-xs btn-outline" onClick={() => closeReport(r.id, 'resolved')}>Resolve</button>
                        <button type="button" className="btn btn-xs btn-ghost" onClick={() => closeReport(r.id, 'dismissed')}>Dismiss</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <Field label={j.suspension ? 'Reason for restoring (optional)' : 'Reason for suspending'} required={!j.suspension} hint={j.suspension ? `Suspended: ${j.suspension.reason}` : 'Shown to the owner and kept in the audit log.'}>
              <textarea className="textarea" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              {j.suspension
                ? <button type="button" className="btn btn-dark" disabled={busy} onClick={() => act('restore')}>{busy ? <span className="spinner" /> : 'Restore listing'}</button>
                : <button type="button" className="btn btn-danger" disabled={busy} onClick={() => act('suspend')}>{busy ? <span className="spinner" /> : 'Suspend listing'}</button>}
              {j.state === 'published' && <Link to={`/jobs/${j.slug}`} className="btn btn-outline"><Eye /> View public page</Link>}
            </div>
          </div>

          {j.moderationHistory.length > 0 && (
            <div>
              <h4>Moderation history</h4>
              <ol className="job-history">
                {j.moderationHistory.map((h, i) => <li key={i}><b>{h.action === 'suspend' ? 'Suspended' : 'Restored'}</b> by {h.by || 'admin'} <span className="tiny muted">{dateTime(h.at)}</span>{h.reason && <div className="small">{h.reason}</div>}</li>)}
              </ol>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

export default function AdminJobs() {
  const [stats, setStats] = useState(null);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const [state, setState] = useState('');
  const [category, setCategory] = useState('');
  const [reported, setReported] = useState(false);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [review, setReview] = useState(null);

  const load = useCallback(() => {
    setFailed('');
    return Promise.all([
      api.get('/admin/jobs/analytics').then((r) => r.data),
      api.get('/admin/jobs', { params: { state: state || undefined, category: category || undefined, reported: reported || undefined, q: query || undefined, page, limit: 15 } }).then((r) => r.data),
    ]).then(([s, d]) => { setStats(s); setData(d); }).catch((e) => setFailed(errMsg(e, 'Jobs could not be loaded')));
  }, [state, category, reported, query, page]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div>
        <h2 className="job-h">Jobs &amp; requirements</h2>
        <p className="muted small mt-1">Requirements publish instantly, so this page is for monitoring and moderation — there is nothing to approve.</p>
      </div>

      <div className="kpi-grid">
        <Stat label="Live now" value={stats?.requirements.live} />
        <Stat label="Total posted" value={stats?.requirements.total} />
        <Stat label="Posted this week" value={stats?.postedLastSevenDays} />
        <Stat label="Applications" value={stats?.applications.total} />
        <Stat label="Applications this week" value={stats?.applications.lastSevenDays} />
        <Stat label="Open reports" value={stats?.openReports} />
        <Stat label="Suspended" value={stats?.requirements.suspended} />
      </div>

      <div className="card card-p">
        <div className="row job-toolbar">
          <div className="tabs" role="tablist" aria-label="State">
            {STATES.map(([v, l]) => <button key={v} type="button" role="tab" aria-selected={state === v} className={state === v ? 'on' : ''} onClick={() => { setState(v); setPage(1); }}>{l}</button>)}
          </div>
        </div>
        <div className="row job-toolbar" style={{ marginTop: 12 }}>
          <form className="input-icon" style={{ flex: '1 1 220px' }} onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(1); }} role="search">
            <Search /><input className="input" placeholder="Title, company or city…" aria-label="Search requirements" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) { setQuery(''); setPage(1); } }} />
          </form>
          <select className="select" style={{ width: 200 }} aria-label="Category" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
            <option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <label className="checkline"><input type="checkbox" checked={reported} onChange={(e) => { setReported(e.target.checked); setPage(1); }} /> <span className="small">Reported only</span></label>
        </div>
      </div>

      {failed ? <LoadError message={failed} onRetry={load} />
        : !data ? <SkeletonGrid count={4} cols="g-2" />
          : data.data.length === 0 ? <Empty icon={Briefcase} title="No requirements match">Try another filter.</Empty> : (
            <>
              <div className="card table-wrap job-table">
                <table className="tbl">
                  <thead><tr><th>Requirement</th><th>Posted by</th><th>Applications</th><th>Reports</th><th>State</th><th /></tr></thead>
                  <tbody>
                    {data.data.map((r) => {
                      const [l, c] = JOB_STATE[r.state] || JOB_STATE.draft;
                      return (
                        <tr key={r.id}>
                          <td><b>{r.title}</b><div className="tiny muted">{r.category} · {r.city}</div></td>
                          <td className="small">{r.owner?.companyName || r.owner?.name}<div className="tiny muted">{r.owner?.role}</div></td>
                          <td>{r.totalApplications}</td>
                          <td>{r.openReports > 0 ? <span className="badge badge-red">{r.openReports} open</span> : '—'}</td>
                          <td><span className={`badge ${c}`}>{l}</span></td>
                          <td><button type="button" className="btn btn-xs btn-dark" onClick={() => setReview(r.id)}>Review</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={data.page} pages={data.pages} onChange={setPage} />
            </>
          )}

      {review && <Review id={review} onClose={() => setReview(null)} onChanged={load} />}
    </div>
  );
}
