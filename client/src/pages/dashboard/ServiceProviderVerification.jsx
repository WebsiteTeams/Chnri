import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { PageLoader, Notice, LoadError } from '../../components/ui.jsx';
import { Shield, Document, Eye, ArrowRight } from '../../components/Icons.jsx';
import { shortDate } from '../../utils/format.js';
import { EDITABLE, LIFECYCLE, TRACK_STATUS, REQUIREMENT_NOTE, docLabel } from '../../utils/serviceProvider.js';

const badge = (status) => TRACK_STATUS[status] || TRACK_STATUS.not_submitted;

export default function ServiceProviderVerification() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');

  const load = useCallback(() => {
    setFailed('');
    Promise.all([
      api.get('/service-provider/profile').then((r) => r.data.data),
      api.get('/service-provider/documents').then((r) => r.data.data),
    ]).then(([profile, documents]) => setData({ profile, documents }))
      .catch((e) => setFailed(errMsg(e, 'Your verification status could not be loaded')));
  }, []);
  useEffect(load, [load]);

  if (failed) return <LoadError message={failed} onRetry={load} />;
  if (!data) return <PageLoader label="Loading verification status…" />;

  const { profile, documents } = data;
  const [label, cls, help] = LIFECYCLE[profile.lifecycleStatus] || LIFECYCLE.draft;
  const current = documents.filter((d) => d.current);
  const earlier = documents.filter((d) => !d.current);

  async function open(doc) {
    try {
      const res = await api.get(`/service-provider/documents/${doc.id}/file`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { toast.error(errMsg(e, 'The file could not be opened')); }
  }

  const row = (d) => (
    <div key={d.id} className="row-between" style={{ borderBottom: '1px solid var(--line-2)', paddingBottom: 10, gap: 12, flexWrap: 'wrap' }}>
      <div style={{ minWidth: 0 }}>
        <div className="small strong">{docLabel(d.type, profile.entityType)}</div>
        <div className="tiny muted">
          {d.track === 'identity' ? 'Identity' : 'Qualification'} · uploaded {shortDate(d.createdAt)}
          {d.reviewedAt ? ` · reviewed ${shortDate(d.reviewedAt)}` : ''}
        </div>
        {d.reviewNote && <div className="tiny" style={{ color: d.status === 'rejected' ? 'var(--red)' : 'var(--muted)' }}>Reviewer: {d.reviewNote}</div>}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <span className={`badge ${badge(d.status)[1]}`}>{badge(d.status)[0]}</span>
        <button type="button" className="btn btn-xs btn-outline" onClick={() => open(d)}><Eye style={{ width: 13, height: 13 }} /> View</button>
      </div>
    </div>
  );

  const track = (Icon, title, status, note) => (
    <div className="card card-p">
      <div className="row-between mb-2">
        <span className="row" style={{ gap: 8 }}><Icon style={{ width: 17, height: 17, color: 'var(--gold-600)' }} /><b className="small">{title}</b></span>
        {status ? <span className={`badge ${badge(status)[1]}`}>{badge(status)[0]}</span> : <span className="badge badge-outline">Not applicable</span>}
      </div>
      <p className="tiny muted">{note}</p>
    </div>
  );

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 14 }}>
        <div>
          <h2 className="row" style={{ gap: 10, flexWrap: 'wrap' }}>Verification <span className={`badge ${cls}`}>{label}</span></h2>
          <p className="muted small mt-1">{help}</p>
        </div>
        {EDITABLE.includes(profile.lifecycleStatus) && (
          <Link to="/register/service" className="btn btn-primary btn-sm">
            {profile.lifecycleStatus === 'draft' ? 'Continue application' : 'Correct and resubmit'} <ArrowRight />
          </Link>
        )}
      </div>

      {profile.lifecycleStatus === 'rejected' && profile.rejectionReason && <Notice type="err">Reason: {profile.rejectionReason}</Notice>}

      <div className="grid g-2">
        {track(Shield, 'Identity', profile.identityStatus, 'Legal name, business type and identity documents.')}
        {track(Document, 'Qualification', profile.qualificationApplicable ? profile.qualificationStatus : null, REQUIREMENT_NOTE[profile.qualificationRequirement] || 'Choose your profession first.')}
      </div>

      {EDITABLE.includes(profile.lifecycleStatus) && (
        <div className="card card-p">
          <h3 className="mb-2">Application progress</h3>
          <div className="score-bar"><span className="score-fill temp-fill-warm" style={{ width: `${profile.completionPct}%` }} /></div>
          <p className="tiny muted mt-1">{profile.completionPct}% complete</p>
        </div>
      )}

      <div className="card card-p">
        <h3 className="mb-2">Current documents</h3>
        {current.length === 0 ? <p className="small muted">No documents uploaded yet.</p> : <div className="stack" style={{ gap: 10 }}>{current.map(row)}</div>}
        {earlier.length > 0 && (
          <details className="mt-3">
            <summary className="small strong">Earlier uploads ({earlier.length})</summary>
            <div className="stack mt-2" style={{ gap: 10 }}>{earlier.map(row)}</div>
          </details>
        )}
        <p className="tiny muted mt-2">Documents are stored encrypted. Only you and RNI reviewers can open them. They never appear on your public service pages.</p>
      </div>

      {profile.lifecycleStatus === 'active' && <RenewalUpload profile={profile} onDone={load} />}
    </div>
  );
}

/** An approved provider can send a renewed document without losing approval. */
function RenewalUpload({ profile, onDone }) {
  const toast = useToast();
  const [type, setType] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [types, setTypes] = useState([]);
  useEffect(() => {
    api.get('/service-provider/category-rules').then((r) => {
      const rule = r.data.data[profile.category];
      setTypes([...new Set([...(r.data.identity_documents[profile.entityType] || []), ...(rule?.docTypes || []), 'other'])]);
    }).catch(() => {});
  }, [profile.category, profile.entityType]);

  async function send(e) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    try {
      const body = new FormData();
      body.append('type', type); body.append('file', file);
      await api.post('/service-provider/documents', body, { headers: { 'Content-Type': 'multipart/form-data' } });
      toast.success('Uploaded. A reviewer will check it.');
      form.reset(); setType(''); setFile(null); onDone();
    } catch (err) { toast.error(errMsg(err, 'Upload failed')); } finally { setBusy(false); }
  }

  return (
    <form className="card card-p" onSubmit={send}>
      <h3 className="mb-2">Send a renewed document</h3>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <select className="select" style={{ maxWidth: 280 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Document type" required>
          <option value="">Choose the document</option>
          {types.map((t) => <option key={t} value={t}>{docLabel(t, profile.entityType)}</option>)}
        </select>
        <input type="file" aria-label="Document file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} required />
        <button className="btn btn-dark btn-sm" disabled={busy || !type || !file}>{busy ? <span className="spinner" /> : 'Upload'}</button>
      </div>
    </form>
  );
}
