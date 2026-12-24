import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { Crumbs, Empty, Field, LoadError, Notice, PageLoader } from '../ui.jsx';

const stamp = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Progress notes for an opportunity. Providers post; investors with an agreement in force read. */
export default function ProjectUpdates({ opportunityId }) {
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ title: '', body: '', milestone: '', progressPercent: '' });
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => { setFailed(false); api.get(`/investments/updates/opportunity/${opportunityId}`).then((r) => setD(r.data)).catch(() => setFailed(true)); }, [opportunityId]);
  useEffect(load, [load]);
  if (failed) return <LoadError message="Could not load project updates." onRetry={load} />;
  if (!d) return <PageLoader label="Loading updates…" />;

  const save = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const pct = f.progressPercent === '' ? undefined : Number(f.progressPercent);
    if (pct !== undefined && !(pct >= 0 && pct <= 100)) { setBusy(false); return setMsg(['err', 'Progress must be between 0 and 100']); }
    const body = { title: f.title.trim(), body: f.body.trim(), ...(f.milestone.trim() ? { milestone: f.milestone.trim() } : {}), ...(pct !== undefined ? { progressPercent: pct } : {}) };
    try {
      if (editing) await api.put(`/investments/updates/mine/${editing}`, body); else await api.post('/investments/updates/mine', { ...body, opportunityId });
      setF({ title: '', body: '', milestone: '', progressPercent: '' }); setEditing(null); setMsg(['ok', editing ? 'Update saved.' : 'Update posted. Investors have been notified.']); load();
    } catch (err) { setMsg(['err', errMsg(err)]); } finally { setBusy(false); }
  };
  const edit = (u) => { setEditing(u.id); setF({ title: u.title, body: u.body, milestone: u.milestone || '', progressPercent: u.progressPercent ?? '' }); window.scrollTo?.({ top: 0 }); };
  const remove = async (u) => { if (!window.confirm('Remove this update?')) return; try { await api.delete(`/investments/updates/mine/${u.id}`); load(); } catch (err) { setMsg(['err', errMsg(err)]); } };

  return (
    <div className="stack" style={{ gap: 12 }}>
      {d.progressPercent != null && <div><div className="small muted">Reported progress</div><div style={{ background: '#e4e8ef', borderRadius: 8, height: 10, overflow: 'hidden' }}><div style={{ width: `${d.progressPercent}%`, background: '#5b3fd1', height: '100%' }} /></div><div className="tiny muted mt-1">{d.progressPercent}% as reported by the provider</div></div>}
      {msg && <Notice type={msg[0]}>{msg[1]}</Notice>}
      {d.canPost && (
        <form className="card card-p stack" style={{ gap: 10 }} onSubmit={save}>
          <h3 style={{ margin: 0 }}>{editing ? 'Edit update' : 'Post an update'}</h3>
          <Field label="Title" required><input className="input" maxLength={140} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="What has happened" required hint="Facts and progress only. Do not promise or guarantee returns."><textarea className="input" rows={4} maxLength={4000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <Field label="Milestone"><input className="input" maxLength={120} value={f.milestone} onChange={(e) => setF({ ...f, milestone: e.target.value })} /></Field>
            <Field label="Overall progress (%)"><input className="input" type="number" min="0" max="100" value={f.progressPercent} onChange={(e) => setF({ ...f, progressPercent: e.target.value })} /></Field>
          </div>
          <div className="row" style={{ gap: 8 }}><button className="btn btn-primary" disabled={busy}>{editing ? 'Save' : 'Post update'}</button>{editing && <button type="button" className="btn btn-outline" onClick={() => { setEditing(null); setF({ title: '', body: '', milestone: '', progressPercent: '' }); }}>Cancel</button>}</div>
        </form>
      )}
      {d.data.length === 0 ? <Empty title="No updates yet">{d.canPost ? 'Post the first one to keep investors informed.' : 'The provider has not posted an update yet.'}</Empty> : d.data.map((u) => (
        <article key={u.id} className="card card-p stack" style={{ gap: 6 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><h4 style={{ margin: 0 }}>{u.title}</h4><span className="tiny muted">{stamp(u.postedAt)}{u.editedAt ? ' · edited' : ''}</span></div>
          {(u.milestone || u.progressPercent != null) && <div className="tiny muted">{u.milestone}{u.milestone && u.progressPercent != null ? ' · ' : ''}{u.progressPercent != null ? `${u.progressPercent}% complete` : ''}</div>}
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{u.body}</p>
          {d.canPost && <div className="row" style={{ gap: 6 }}><button className="btn btn-xs btn-outline" onClick={() => edit(u)}>Edit</button><button className="btn btn-xs btn-danger" onClick={() => remove(u)}>Remove</button></div>}
        </article>
      ))}
    </div>
  );
}

/** The page investors reach from an update notification. */
export function UpdatesPage() {
  const { oppId } = useParams();
  return (
    <div className="stack" style={{ gap: 14 }}>
      <Crumbs items={[{ to: '/dashboard/investor', label: 'Investor dashboard' }, { label: 'Project updates' }]} />
      <h2>Project updates</h2>
      <p className="muted small" style={{ margin: 0 }}>Progress notes from the provider. They describe the project; they are not a promise of returns. <Link to="/dashboard/investor/agreements">My agreements</Link></p>
      <ProjectUpdates opportunityId={oppId} />
    </div>
  );
}
