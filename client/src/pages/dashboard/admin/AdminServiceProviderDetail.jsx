import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useToast } from '../../../context/ToastContext.jsx';
import { Modal, Notice, PageLoader } from '../../../components/ui.jsx';
import { timeAgo, titleCase, shortDate } from '../../../utils/format.js';
import { ChevronLeft, Shield, Eye, Check, X, Clock } from '../../../components/Icons.jsx';
import { useStaffBase } from '../../../staff/staffBase.js';
import { LIFECYCLE, TRACK_STATUS, REQUIREMENT_NOTE, docLabel, historyLabel } from '../../../utils/serviceProvider.js';

const badge = (status) => {
  const [label, cls] = TRACK_STATUS[status] || TRACK_STATUS.not_submitted;
  return <span className={`badge ${cls}`}>{label}</span>;
};
const words = (v) => titleCase(String(v || '').replace(/_/g, ' '));

export default function AdminServiceProviderDetail() {
  const base = useStaffBase();
  const { id } = useParams();
  const { user: me } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState({});
  const [ask, setAsk] = useState(null); // { title, reasonRequired, confirm, run }
  const [preview, setPreview] = useState(null); // { url, type, title }
  const [staff, setStaff] = useState([]);
  const isAdmin = me?.role === 'admin';

  const load = useCallback(() => api.get(`/admin/service-applications/${id}`)
    .then((r) => { setData(r.data.data); setFailed(''); })
    .catch((e) => setFailed(errMsg(e, 'Application not found'))), [id]);
  useEffect(() => { setData(null); load(); }, [load]);
  useEffect(() => {
    if (isAdmin) api.get(`/admin/service-applications/${id}/reviewers`).then((r) => setStaff(r.data.data)).catch(() => {});
  }, [id, isAdmin]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  async function act(request, done) {
    setBusy(true);
    try {
      const r = await request();
      toast.success(done || r.data.message);
      setAsk(null);
    } catch (err) {
      toast.error(errMsg(err));
    } finally { setBusy(false); load(); }
  }
  const put = (path, body) => () => api.put(`/admin/service-applications/${id}${path}`, body);
  const post = (path) => () => api.post(`/admin/service-applications/${id}${path}`);

  async function view(doc) {
    try {
      const res = await api.get(`/admin/service-documents/${doc.id}/file`, { responseType: 'blob' });
      setPreview({ url: URL.createObjectURL(res.data), type: res.data.type, title: docLabel(doc.type, data.profile.entityType) });
    } catch (err) { toast.error(errMsg(err, 'Could not open the document')); }
  }

  async function reveal(doc) {
    try {
      const { data: r } = await api.get(`/admin/service-documents/${doc.id}/reveal`);
      setRevealed((v) => ({ ...v, [doc.id]: r.data.idNumber || '—' }));
    } catch (err) { toast.error(errMsg(err)); }
  }

  if (failed && !data) return <Notice type="err">{failed}</Notice>;
  if (!data) return <PageLoader label="Loading application…" />;

  const { profile, user, documents, history, categoryRule, review } = data;
  const [label, cls] = LIFECYCLE[profile.lifecycleStatus] || LIFECYCLE.draft;
  const requirement = review.qualificationRequirement;
  const closed = ['draft', 'rejected'].includes(profile.lifecycleStatus);
  const locked = busy || closed || !!review.lockedBy;
  const approved = profile.lifecycleStatus === 'active';

  const reject = (title, run) => setAsk({ title, reasonRequired: true, confirm: 'Reject', run });

  const trackCard = (key, title, status, note) => (
    <div className="card card-p">
      <div className="row-between mb-1"><b className="small">{title}</b>{badge(status)}</div>
      {note && <p className="tiny muted mb-2">{note}</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-xs btn-primary" disabled={locked || status === 'verified'} onClick={() => act(put(`/${key}`, { decision: 'verified' }))}><Check style={{ width: 12, height: 12 }} /> Verify</button>
        <button type="button" className="btn btn-xs btn-danger" disabled={locked || status === 'rejected'} onClick={() => reject(`Reject ${title.toLowerCase()}`, (reason) => act(put(`/${key}`, { decision: 'rejected', reason })))}><X style={{ width: 12, height: 12 }} /> Reject</button>
        <button type="button" className="btn btn-xs btn-outline" disabled={locked || status === 'under_review'} onClick={() => act(put(`/${key}`, { decision: 'under_review' }))}><Clock style={{ width: 12, height: 12 }} /> Under review</button>
      </div>
    </div>
  );

  const spec = (name, value) => <div className="spec-row"><span>{name}</span><b>{value || '—'}</b></div>;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <Link to={`${base}/service-providers`} className="row" style={{ gap: 6, width: 'fit-content' }}>
        <ChevronLeft style={{ width: 16, height: 16 }} /> <span className="small">Back to applications</span>
      </Link>

      <div className="row-between" style={{ flexWrap: 'wrap', gap: 14 }}>
        <div>
          <h2 className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            {user.name} <span className={`badge ${cls}`}>{label}</span>
            {user.verified && <span className="badge badge-green"><Shield style={{ width: 12, height: 12 }} /> Verified provider</span>}
            {user.status === 'suspended' && <span className="badge badge-red">Account suspended</span>}
          </h2>
          <p className="muted small mt-1">{user.email} · {user.phone} · joined {shortDate(user.createdAt)}</p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline btn-sm" disabled={busy}
                  onClick={() => setAsk({
                    title: user.status === 'active' ? 'Suspend this account?' : 'Reactivate this account?',
                    body: user.status === 'active' ? 'The provider is signed out of publishing and their services leave the public site.' : 'The account can sign in again.',
                    confirm: user.status === 'active' ? 'Suspend' : 'Reactivate',
                    run: () => act(() => api.put(`/admin/users/${id}/status`, { status: user.status === 'active' ? 'suspended' : 'active' })),
                  })}>
            {user.status === 'active' ? 'Suspend' : 'Reactivate'}
          </button>
          {profile.lifecycleStatus === 'rejected' ? (
            <button type="button" className="btn btn-dark btn-sm" disabled={busy} onClick={() => act(put('/reopen'))}>Reopen application</button>
          ) : (
            <button type="button" className="btn btn-danger btn-sm" disabled={locked} onClick={() => reject('Reject the whole application', (reason) => act(put('/reject', { reason })))}>Reject application</button>
          )}
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || approved || !!review.lockedBy || review.blockers.length > 0} onClick={() => act(put('/approve'))}>
            {approved ? 'Approved' : 'Approve provider'}
          </button>
        </div>
      </div>

      {review.lockedBy && <Notice type="info">{review.lockedBy} is reviewing this application. An administrator can reassign it.</Notice>}
      {!approved && review.blockers.length > 0 && <Notice type="info">Before approval: {review.blockers.join('. ')}.</Notice>}
      {profile.lifecycleStatus === 'rejected' && profile.rejectionReason && <Notice type="err">Rejected: {profile.rejectionReason}</Notice>}

      <div className="card card-p">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <b className="small">Reviewer: {review.reviewer?.name || 'Unassigned'}</b>
            <div className="tiny muted">{review.assignedAt ? `Since ${timeAgo(review.assignedAt)}` : 'The first decision takes the application.'}</div>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {isAdmin && (
              <>
                <select className="select" style={{ maxWidth: 220 }} aria-label="Assign reviewer" value={review.reviewer?.id || ''} disabled={busy}
                        onChange={(e) => act(put('/assign', { reviewer_id: e.target.value || null }))}>
                  <option value="">Unassigned</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.role})</option>)}
                </select>
                <select className="select" style={{ maxWidth: 160 }} aria-label="Priority" value={review.priority} disabled={busy}
                        onChange={(e) => act(put('/assign', { priority: e.target.value }))}>
                  <option value="normal">Normal priority</option>
                  <option value="high">High priority</option>
                </select>
              </>
            )}
            {!review.reviewer && !closed && <button type="button" className="btn btn-dark btn-xs" disabled={busy} onClick={() => act(post('/claim'))}>Claim</button>}
            {review.mine && <button type="button" className="btn btn-outline btn-xs" disabled={busy} onClick={() => act(post('/release'))}>Release</button>}
            {profile.lifecycleStatus === 'submitted' && <button type="button" className="btn btn-primary btn-xs" disabled={busy || !!review.lockedBy} onClick={() => act(post('/start'))}>Start review</button>}
          </div>
        </div>
      </div>

      <div className="card card-p" style={{ background: 'var(--line-2)' }}>
        <b className="small">Checklist for {categoryRule?.label || 'a provider with no profession selected'}</b>
        <ul className="tiny muted mt-1 stack" style={{ gap: 4 }}>
          <li>Identity: business details and identity documents are required.</li>
          <li>Qualification: {REQUIREMENT_NOTE[requirement] || 'No profession selected.'}{categoryRule?.registrationLabel && requirement !== 'not_applicable' ? ` ${categoryRule.registrationLabel}${categoryRule.authority ? ` from ${categoryRule.authority}` : ''}.` : ''}</li>
          {review.missingRequired.length > 0 && <li>Missing or rejected: {review.missingRequired.map((t) => docLabel(t)).join(', ')}.</li>}
          {categoryRule?.note && <li>{categoryRule.note}</li>}
        </ul>
      </div>

      <div className="grid g-2">
        <div className="card card-p">
          <h3 className="mb-2">Identity and business</h3>
          <div className="spec-grid">
            {spec('Entity type', words(profile.entityType))}
            {spec('Legal name', profile.legalEntityName)}
            {spec('Trade name', profile.tradeName)}
            {spec('PAN', profile.pan)}
            {spec('GSTIN', profile.gstin)}
            {spec('Registered address', profile.registeredAddress)}
            {requirement !== 'not_applicable' && (
              <>
                {spec('Registration number', profile.professionalRegistrationNumber)}
                {spec('Issuing authority', profile.issuingAuthority)}
                {spec('Registration date', profile.registrationDate && shortDate(profile.registrationDate))}
                {spec('Expiry date', profile.expiryDate && shortDate(profile.expiryDate))}
              </>
            )}
          </div>
        </div>
        <div className="stack" style={{ gap: 14 }}>
          {trackCard('identity', 'Identity', profile.identityStatus)}
          {['required', 'optional'].includes(requirement)
            ? trackCard('qualification', 'Qualification', profile.qualificationStatus, REQUIREMENT_NOTE[requirement])
            : <div className="card card-p"><b className="small">Qualification</b><p className="tiny muted">{REQUIREMENT_NOTE.not_applicable}</p></div>}
        </div>
      </div>

      <div className="card card-p">
        <h3 className="mb-2">Documents</h3>
        {documents.length === 0 ? <p className="small muted">No documents uploaded.</p> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Document</th><th>Check</th><th>ID number</th><th>Status</th><th>Reviewer and note</th><th>Uploaded</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {documents.map((d) => (
                  <tr key={d.id} style={d.current ? undefined : { opacity: 0.6 }}>
                    <td><div className="small strong">{docLabel(d.type, profile.entityType)}</div><div className="tiny muted">{d.current ? 'Current' : 'Replaced'}</div></td>
                    <td className="small">{words(d.track)}</td>
                    <td className="small nowrap">
                      {d.idNumber ? (revealed[d.id] || d.idNumber) : '—'}
                      {d.idNumber && !revealed[d.id] && <button type="button" className="btn btn-xs btn-ghost" onClick={() => reveal(d)}>Reveal</button>}
                    </td>
                    <td>{badge(d.status)}</td>
                    <td className="tiny muted">{d.reviewedBy ? `${d.reviewedBy}, ${shortDate(d.reviewedAt)}` : '—'}{d.reviewNote && <div>{d.reviewNote}</div>}</td>
                    <td className="muted small nowrap">{timeAgo(d.createdAt)}</td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <button type="button" className="btn btn-xs btn-outline" onClick={() => view(d)}><Eye style={{ width: 12, height: 12 }} /> View</button>
                        {d.current && (d.track === 'identity' || requirement !== 'not_applicable') && (
                          <>
                            <button type="button" className="btn btn-xs btn-primary" aria-label={`Verify ${docLabel(d.type)}`} disabled={locked || d.status === 'verified'}
                                    onClick={() => act(() => api.put(`/admin/service-documents/${d.id}/review`, { decision: 'verified' }))}><Check style={{ width: 12, height: 12 }} /></button>
                            <button type="button" className="btn btn-xs btn-danger" aria-label={`Reject ${docLabel(d.type)}`} disabled={locked || d.status === 'rejected'}
                                    onClick={() => reject(`Reject ${docLabel(d.type)}`, (reason) => act(() => api.put(`/admin/service-documents/${d.id}/review`, { decision: 'rejected', reason })))}><X style={{ width: 12, height: 12 }} /></button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card card-p">
        <h3 className="mb-2">History</h3>
        {history.length === 0 ? <p className="small muted">No staff actions yet.</p> : (
          <ul className="stack" style={{ gap: 10 }}>
            {history.map((h) => (
              <li key={h.id} className="row-between" style={{ borderBottom: '1px solid var(--line-2)', paddingBottom: 8, gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div className="small strong">{historyLabel(h.action)}{h.newStatus ? `: ${h.previousStatus ? `${words(h.previousStatus)} → ` : ''}${words(h.newStatus)}` : ''}</div>
                  {h.reason && <div className="tiny muted">{h.reason}</div>}
                </div>
                <div className="tiny muted nowrap">{h.adminName} · {timeAgo(h.createdAt)}</div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {ask && <ConfirmDialog ask={ask} busy={busy} onClose={() => setAsk(null)} />}
      {preview && (
        <Modal title={preview.title} onClose={() => setPreview(null)}
               footer={<a className="btn btn-outline btn-sm" href={preview.url} target="_blank" rel="noreferrer">Open in a new tab</a>}>
          {preview.type?.startsWith('image/')
            ? <img src={preview.url} alt={preview.title} style={{ maxWidth: '100%', maxHeight: '65vh', display: 'block', margin: '0 auto' }} />
            : <iframe src={preview.url} title={preview.title} style={{ width: '100%', height: '65vh', border: 0 }} />}
        </Modal>
      )}
    </div>
  );
}

function ConfirmDialog({ ask, busy, onClose }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title={ask.title} onClose={onClose}>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); ask.run(reason.trim()); }}>
        {ask.body && <p className="small">{ask.body}</p>}
        {ask.reasonRequired && (
          <div className="field">
            <label htmlFor="review-reason">Reason (shown to the provider) <span className="req">*</span></label>
            <textarea id="review-reason" className="textarea" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus required />
          </div>
        )}
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>Cancel</button>
          <button className="btn btn-danger btn-sm" disabled={busy || (ask.reasonRequired && reason.trim().length < 3)}>{ask.confirm}</button>
        </div>
      </form>
    </Modal>
  );
}
