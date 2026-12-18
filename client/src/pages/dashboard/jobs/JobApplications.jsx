import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, Pagination, SkeletonGrid } from '../../../components/ui.jsx';
import { Download, Document, Mail, Phone, Search, Users, Whatsapp } from '../../../components/Icons.jsx';
import { shortDate, timeAgo } from '../../../utils/format.js';
import { APPLICATION_STATUS, APPLICATION_STATUS_ORDER, dateTime, fileSize, whatsappLink } from '../../../utils/jobs.js';

const SORTS = [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['experience', 'Most experienced'], ['salary', 'Lowest expected salary']];

const Status = ({ s }) => { const [l, c] = APPLICATION_STATUS[s] || [s, 'badge-outline']; return <span className={`badge ${c}`}>{l}</span>; };

/** Downloads a protected file with the sign-in header, then hands it to the browser. */
async function saveFile(url, fallbackName) {
  const res = await api.get(url, { responseType: 'blob' });
  const cd = res.headers['content-disposition'] || '';
  const name = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)?.[1];
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href; a.download = name ? decodeURIComponent(name) : fallbackName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}

function Detail({ jobId, applicationId, onClose, onChanged }) {
  const toast = useToast();
  const [a, setA] = useState(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState('');
  const [interview, setInterview] = useState({ at: '', note: '' });
  const [busy, setBusy] = useState('');
  const base = `/jobs/${jobId}/applications/${applicationId}`;

  useEffect(() => {
    let live = true;
    api.get(base).then((r) => { if (live) { setA(r.data.data); setNotes(r.data.data.ownerNotes || ''); onChanged(); } })
      .catch((e) => live && setError(errMsg(e, 'This application could not be opened')));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  async function setStatus(status, extra = {}) {
    setBusy(status);
    try {
      const { data } = await api.patch(`${base}/status`, { status, ...extra });
      setA(data.data); toast.success(`Marked ${APPLICATION_STATUS[status][0].toLowerCase()}`); onChanged();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(''); }
  }
  async function saveNotes() {
    setBusy('notes');
    try { await api.patch(`${base}/notes`, { notes }); setA((x) => ({ ...x, ownerNotes: notes })); toast.success('Note saved'); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(''); }
  }
  const download = (url, name) => saveFile(url, name).catch((e) => toast.error(e.response?.status === 404 ? 'File not found' : 'The file could not be downloaded'));

  return (
    <Modal title={a ? a.applicantName : 'Application'} onClose={onClose}>
      {error ? <Notice type="err">{error}</Notice> : !a ? <div className="skel" style={{ height: 220 }} /> : (
        <div className="stack job-detail-modal" style={{ gap: 18 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <Status s={a.status} />
            <span className="muted small">Applied {timeAgo(a.appliedAt)}{a.hasAccount ? ' · RNI member' : ''}</span>
          </div>

          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <a className="btn btn-sm btn-dark" href={`tel:${a.mobile}`}><Phone /> Call {a.mobile}</a>
            <a className="btn btn-sm btn-outline" href={whatsappLink(a.mobile, `Hi ${a.applicantName}, thank you for applying for ${a.jobTitle || 'the role'}.`)} target="_blank" rel="noopener noreferrer"><Whatsapp /> WhatsApp</a>
            {a.email && <a className="btn btn-sm btn-outline" href={`mailto:${a.email}`}><Mail /> Email</a>}
          </div>

          <dl className="job-summary">
            <div><dt>Location</dt><dd>{a.location || '—'}</dd></div>
            <div><dt>Experience</dt><dd>{a.totalExperience !== null ? `${a.totalExperience} yrs` : '—'}</dd></div>
            <div><dt>Current title</dt><dd>{a.currentJobTitle || '—'}</dd></div>
            <div><dt>Expected salary</dt><dd>{a.expectedSalary !== null ? `₹${Number(a.expectedSalary).toLocaleString('en-IN')} / month` : '—'}</dd></div>
            <div><dt>Education</dt><dd>{a.education || '—'}</dd></div>
            <div><dt>Available</dt><dd>{a.availability || '—'}</dd></div>
          </dl>
          {a.skills.length > 0 && <div className="job-tags">{a.skills.map((s) => <span key={s} className="badge badge-outline">{s}</span>)}</div>}
          {a.coverMessage && <div><h4>Cover message</h4><p className="job-pre small">{a.coverMessage}</p></div>}

          <div>
            <h4>Documents</h4>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              {a.hasResume ? <button type="button" className="btn btn-sm btn-outline" onClick={() => download(`${base}/resume`, `${a.applicantName}-resume.pdf`)}><Download /> Resume</button> : <span className="muted small">No resume uploaded</span>}
              {a.documents.map((d) => (
                <button key={d.index} type="button" className="btn btn-sm btn-outline" onClick={() => download(`${base}/documents/${d.index}`, d.name)}><Document /> {d.name} <span className="muted">({fileSize(d.size)})</span></button>
              ))}
            </div>
          </div>

          <div>
            <h4>Move this candidate</h4>
            <div className="job-status-grid" style={{ marginTop: 8 }}>
              {APPLICATION_STATUS_ORDER.filter((s) => s !== 'new' && s !== 'viewed' && s !== 'interview_scheduled').map((s) => (
                <button key={s} type="button" className={`btn btn-xs ${a.status === s ? 'btn-dark' : 'btn-outline'}`} disabled={!!busy || a.status === s} onClick={() => setStatus(s)}>
                  {busy === s ? <span className="spinner" /> : APPLICATION_STATUS[s][0]}
                </button>
              ))}
            </div>
            <div className="job-interview">
              <Field label="Schedule an interview">
                <input className="input" type="datetime-local" value={interview.at} onChange={(e) => setInterview((x) => ({ ...x, at: e.target.value }))} />
              </Field>
              <Field label="Note for the candidate (optional)"><input className="input" value={interview.note} maxLength={500} onChange={(e) => setInterview((x) => ({ ...x, note: e.target.value }))} placeholder="Address, who to ask for…" /></Field>
              <button type="button" className="btn btn-sm btn-primary" disabled={!interview.at || !!busy}
                      onClick={() => setStatus('interview_scheduled', { interviewAt: new Date(interview.at).toISOString(), interviewNote: interview.note.trim() || undefined })}>
                {busy === 'interview_scheduled' ? <span className="spinner" /> : 'Schedule interview'}
              </button>
            </div>
            {a.interviewAt && <p className="small mt-3"><b>Interview:</b> {dateTime(a.interviewAt)}{a.interviewNote ? ` — ${a.interviewNote}` : ''}</p>}
          </div>

          <div>
            <Field label="Private notes" hint="Only you can see these — never shown to the candidate.">
              <textarea className="textarea" rows={3} maxLength={3000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <button type="button" className="btn btn-sm btn-dark mt-3" disabled={busy === 'notes' || notes === (a.ownerNotes || '')} onClick={saveNotes}>{busy === 'notes' ? <span className="spinner" /> : 'Save note'}</button>
          </div>

          {a.statusHistory.length > 0 && (
            <div>
              <h4>History</h4>
              <ol className="job-history">{a.statusHistory.map((h, i) => <li key={i}><Status s={h.status} /> <span className="tiny muted">{dateTime(h.at)}</span></li>)}</ol>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

export default function JobApplications() {
  const { id } = useParams(); // absent on "all applications"
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [job, setJob] = useState(null);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('newest');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState(new Set());
  const [bulk, setBulk] = useState('');
  const [busy, setBusy] = useState(false);
  const openId = params.get('application');
  const [openJob, setOpenJob] = useState(id || null);

  useEffect(() => {
    if (!id) return;
    api.get(`/jobs/my-requirements/${id}`).then((r) => setJob(r.data.data)).catch((e) => setFailed(errMsg(e, 'This requirement could not be found')));
  }, [id]);

  const listUrl = id ? `/jobs/${id}/applications` : '/jobs/applications';
  const load = useCallback(() => {
    setFailed('');
    return api.get(listUrl, { params: { status: status || undefined, q: query || undefined, sort, page, limit: 15 } })
      .then((r) => setData(r.data)).catch((e) => setFailed(errMsg(e, 'Applications could not be loaded')));
  }, [listUrl, status, query, sort, page]);
  useEffect(() => { setData(null); setPicked(new Set()); load(); }, [load]);

  // a notification link opens the application directly
  useEffect(() => {
    if (!openId) return;
    if (id) { setOpenJob(id); return; }
    const hit = data?.data.find((x) => x.id === openId);
    if (hit) setOpenJob(hit.jobId);
  }, [openId, id, data]);

  const rows = data?.data || [];
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const togglePick = (rid) => setPicked((s) => { const n = new Set(s); if (n.has(rid)) n.delete(rid); else n.add(rid); return n; });

  async function applyBulk() {
    if (!bulk || picked.size === 0) return;
    setBusy(true);
    try {
      const byJob = new Map();
      rows.filter((r) => picked.has(r.id)).forEach((r) => byJob.set(r.jobId, [...(byJob.get(r.jobId) || []), r.id]));
      let updated = 0;
      for (const [jobId, ids] of byJob) {
        const { data: r } = await api.patch(`/jobs/${jobId}/applications/bulk-status`, { ids, status: bulk });
        updated += r.updated;
      }
      toast.success(`${updated} application${updated === 1 ? '' : 's'} marked ${APPLICATION_STATUS[bulk][0].toLowerCase()}`);
      setBulk(''); setPicked(new Set()); await load();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  async function exportCsv() {
    const target = id || [...new Set(rows.map((r) => r.jobId))][0];
    if (!target) return;
    try { await saveFile(`/jobs/${target}/applications/export`, 'applications.csv'); }
    catch { toast.error('The export could not be created'); }
  }

  const closeDetail = () => { const n = new URLSearchParams(params); n.delete('application'); setParams(n, { replace: true }); if (!id) setOpenJob(null); };
  const counts = data?.counts;
  const cards = useMemo(() => [
    ['all', 'All applicants', counts?.all], ['new', 'New', counts?.new], ['shortlisted', 'Shortlisted', counts?.shortlisted],
    ['interview_scheduled', 'Interviews', counts?.interview_scheduled], ['hired', 'Hired', counts?.hired], ['rejected', 'Rejected', counts?.rejected],
  ], [counts]);

  const multiJob = !id && new Set(rows.map((r) => r.jobId)).size > 1;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <nav className="job-crumbs job-crumbs-dash" aria-label="Breadcrumb"><Link to="/dashboard/jobs">My requirements</Link><span aria-hidden="true">/</span><span>{id ? 'Applicants' : 'All applications'}</span></nav>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 className="job-h">{id ? (job?.title || 'Applicants') : 'All applications'}</h2>
          <p className="muted small mt-1">{id ? 'Applicants for this requirement. ' : ''}Only you can see these — candidate details are never shown publicly.</p>
        </div>
        <button type="button" className="btn btn-outline" onClick={exportCsv} disabled={!rows.length || multiJob} title={multiJob ? 'Open one requirement to export its applicants' : undefined}><Download /> Export CSV</button>
      </div>

      <div className="kpi-grid job-kpis">
        {cards.map(([key, label, n]) => (
          <button key={key} type="button" className={`card kpi job-kpi ${(status || 'all') === key ? 'on' : ''}`} onClick={() => { setStatus(key === 'all' ? '' : key); setPage(1); }} aria-pressed={(status || 'all') === key}>
            <b>{n ?? '–'}</b><span>{label}</span>
          </button>
        ))}
      </div>

      <div className="card card-p">
        <div className="row job-toolbar">
          <form className="input-icon" style={{ flex: '1 1 240px' }} onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(1); }} role="search">
            <Search />
            <input className="input" placeholder="Search name, mobile, email, location…" aria-label="Search applicants" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) { setQuery(''); setPage(1); } }} />
          </form>
          <select className="select" style={{ width: 190 }} aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {APPLICATION_STATUS_ORDER.map((s) => <option key={s} value={s}>{APPLICATION_STATUS[s][0]}</option>)}
          </select>
          <select className="select" style={{ width: 190 }} aria-label="Sort" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {picked.size > 0 && (
          <div className="row job-bulk" role="region" aria-label="Bulk actions">
            <b>{picked.size} selected</b>
            <select className="select" style={{ width: 190 }} aria-label="Bulk status" value={bulk} onChange={(e) => setBulk(e.target.value)}>
              <option value="">Move to…</option>
              {APPLICATION_STATUS_ORDER.filter((s) => s !== 'new' && s !== 'interview_scheduled').map((s) => <option key={s} value={s}>{APPLICATION_STATUS[s][0]}</option>)}
            </select>
            <button type="button" className="btn btn-sm btn-dark" disabled={!bulk || busy} onClick={applyBulk}>{busy ? <span className="spinner" /> : 'Apply'}</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPicked(new Set())}>Clear</button>
          </div>
        )}
      </div>

      {failed ? <LoadError message={failed} onRetry={load} />
        : !data ? <SkeletonGrid count={4} cols="g-2" />
          : rows.length === 0 ? (
            <Empty icon={Users} title={query || status ? 'No applicants match' : 'No applications yet'}>
              {query || status ? 'Try a different search or status.' : 'When candidates apply you are notified here, and you can call or WhatsApp them straight from this page.'}
            </Empty>
          ) : (
            <>
              <div className="card table-wrap job-table">
                <table className="tbl">
                  <thead><tr>
                    <th style={{ width: 36 }}><input type="checkbox" aria-label="Select all on this page" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.id)))} /></th>
                    <th>Candidate</th><th>Experience</th><th>Expected</th>{!id && <th>Role</th>}<th>Applied</th><th>Status</th><th />
                  </tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className={r.status === 'new' ? 'job-new' : ''}>
                        <td><input type="checkbox" aria-label={`Select ${r.applicantName}`} checked={picked.has(r.id)} onChange={() => togglePick(r.id)} /></td>
                        <td><button type="button" className="linklike strong" onClick={() => { setOpenJob(r.jobId); const n = new URLSearchParams(params); n.set('application', r.id); setParams(n, { replace: true }); }}>{r.applicantName}</button>
                          <div className="tiny muted">{r.mobile}{r.location ? ` · ${r.location}` : ''}</div></td>
                        <td>{r.totalExperience !== null ? `${r.totalExperience} yrs` : '—'}</td>
                        <td>{r.expectedSalary !== null ? `₹${Number(r.expectedSalary).toLocaleString('en-IN')}` : '—'}</td>
                        {!id && <td className="small">{r.jobTitle}</td>}
                        <td className="small" title={dateTime(r.appliedAt)}>{shortDate(r.appliedAt)}</td>
                        <td><Status s={r.status} /></td>
                        <td>
                          <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                            <a className="btn btn-xs btn-outline" href={`tel:${r.mobile}`} aria-label={`Call ${r.applicantName}`}><Phone /></a>
                            <a className="btn btn-xs btn-outline" href={whatsappLink(r.mobile)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${r.applicantName}`}><Whatsapp /></a>
                            <button type="button" className="btn btn-xs btn-dark" onClick={() => { setOpenJob(r.jobId); const n = new URLSearchParams(params); n.set('application', r.id); setParams(n, { replace: true }); }}>View</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={data.page} pages={data.pages} onChange={setPage} />
            </>
          )}

      {openId && openJob && <Detail jobId={openJob} applicationId={openId} onClose={closeDetail} onChanged={load} />}
    </div>
  );
}
