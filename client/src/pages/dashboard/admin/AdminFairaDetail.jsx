import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { LoadError, Modal, Notice, PageLoader } from '../../../components/ui.jsx';
import { FairaStatusBadge } from '../../../components/faira/FairaBadge.jsx';
import { ChevronLeft, Check, Eye } from '../../../components/Icons.jsx';
import { shortDate, ROLE_LABEL } from '../../../utils/format.js';
import { FILE_LABEL, designationOf, boardOf, placeOf } from '../../../utils/faira.js';

const ACTIONS = {
  reject: { title: 'Reject membership', field: 'reason', label: 'Reason for rejection (shown to the member)', cta: 'Reject', required: true, danger: true },
  'request-correction': { title: 'Request a correction', field: 'instructions', label: 'What should the member fix? (shown to the member)', cta: 'Request correction', required: true },
  expire: { title: 'Mark membership expired', field: 'reason', label: 'Note (optional)', cta: 'Mark expired', required: false, danger: true },
};

export default function AdminFairaDetail() {
  const { userId } = useParams();
  const toast = useToast();
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [docs, setDocs] = useState({}); // kind -> { url, type }

  const load = () => api.get(`/admin/faira/${userId}`).then((r) => setD(r.data.data)).catch(() => setFailed(true));
  useEffect(() => { load(); }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => Object.values(docs).forEach((x) => URL.revokeObjectURL(x.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <LoadError message="Could not load this request." onRetry={() => { setFailed(false); load(); }} />;
  if (!d) return <PageLoader label="Loading request…" />;
  const f = d.faira;

  async function show(kind) {
    try {
      const r = await api.get(`/admin/faira/${userId}/files/${kind}`, { responseType: 'blob' });
      setDocs((x) => ({ ...x, [kind]: { url: URL.createObjectURL(r.data), type: r.data.type } }));
    } catch (e) { toast.error(errMsg(e)); }
  }

  async function act(action, body) {
    setBusy(true); setErr('');
    try {
      await api.post(`/admin/faira/${userId}/${action}`, body);
      toast.success('Done');
      setDialog(null); setText('');
      await load();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  const spec = dialog && ACTIONS[dialog];

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <Link to="/dashboard/admin/faira" className="small muted row" style={{ gap: 4 }}><ChevronLeft style={{ width: 14, height: 14 }} /> All requests</Link>
          <h2 className="mt-1">{d.user.name}</h2>
          <p className="muted small">{ROLE_LABEL[d.user.role] || d.user.role} · {d.user.email} · {d.user.phone}</p>
        </div>
        <FairaStatusBadge status={f.status} />
      </div>
      {err && !dialog && <Notice type="err">{err}</Notice>}

      <div className="faira-review">
        <div className="stack" style={{ gap: 16 }}>
          <section className="card card-p">
            <h3 className="mb-2">Membership claim</h3>
            <div className="spec-grid">
              <div className="spec-row"><span>FAIRA membership ID</span><b>{f.membership_id}</b></div>
              <div className="spec-row"><span>Designation</span><b>{designationOf(f)}</b></div>
              <div className="spec-row"><span>Board affiliation</span><b>{boardOf(f)}</b></div>
              <div className="spec-row"><span>State / district</span><b>{placeOf(f)}</b></div>
              <div className="spec-row"><span>Public display consent</span><b>{f.show_publicly ? 'Yes' : 'No'}</b></div>
              <div className="spec-row"><span>Submitted</span><b>{shortDate(f.submitted_at)}</b></div>
              {f.verified_at && <div className="spec-row"><span>Verified</span><b>{shortDate(f.verified_at)}</b></div>}
              {f.rejection_reason && <div className="spec-row"><span>Rejection reason</span><b>{f.rejection_reason}</b></div>}
              {f.correction_instructions && <div className="spec-row"><span>Correction asked</span><b>{f.correction_instructions}</b></div>}
            </div>
          </section>

          <section className="card card-p">
            <h3 className="mb-2">RNI profile</h3>
            <div className="spec-grid">
              <div className="spec-row"><span>Account type</span><b>{ROLE_LABEL[d.user.role] || d.user.role}</b></div>
              <div className="spec-row"><span>Company</span><b>{d.user.company_name || '—'}</b></div>
              <div className="spec-row"><span>City</span><b>{d.user.city || '—'}</b></div>
              <div className="spec-row"><span>RNI account</span><b>{d.user.approval_status}{d.user.is_verified ? ' · verified' : ''}</b></div>
              <div className="spec-row"><span>Joined</span><b>{shortDate(d.user.joined_at)}</b></div>
            </div>
            <Link to={`/dashboard/admin/users/${d.user.id}`} className="btn btn-outline btn-xs mt-2">Open full account</Link>
          </section>

          <section className="card card-p">
            <h3 className="mb-2">Decision</h3>
            <p className="small muted mb-2">Compare the documents with the claim. Only you decide — uploads never verify anyone automatically.</p>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {f.status === 'pending' && <>
                <button className="btn btn-primary" disabled={busy} onClick={() => act('approve')}><Check /> Approve</button>
                <button className="btn btn-outline" onClick={() => { setDialog('request-correction'); setErr(''); }}>Request correction</button>
              </>}
              {['pending', 'correction_required'].includes(f.status) && <button className="btn btn-outline" onClick={() => { setDialog('reject'); setErr(''); }}>Reject</button>}
              {f.status === 'verified' && <button className="btn btn-outline" onClick={() => { setDialog('expire'); setErr(''); }}>Mark expired</button>}
              {!['pending', 'correction_required', 'verified'].includes(f.status) && <span className="small muted">Waiting for the member to resubmit.</span>}
            </div>
          </section>

          <section className="card card-p">
            <h3 className="mb-2">History</h3>
            {d.history.length === 0 ? <p className="small muted">No activity yet.</p> : (
              <ul className="faira-history">
                {d.history.map((h, i) => (
                  <li key={i}>
                    <b>{h.action.replace('faira_', '').replace(/_/g, ' ')}</b>{h.to ? ` → ${h.to.replace('_', ' ')}` : ''}
                    <div className="muted tiny">{h.by?.name || 'Member'} · {shortDate(h.at)}{h.reason ? ` · ${h.reason}` : ''}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className="card card-p faira-docs">
          <h3>Documents <span className="tiny muted">(private — viewing is logged)</span></h3>
          {['certificate', 'id_card', 'photo'].map((k) => (
            <div key={k}>
              <div className="row-between mb-1" style={{ gap: 8 }}>
                <b className="small">{FILE_LABEL[k]}</b>
                <span className="row" style={{ gap: 6 }}>
                  {!docs[k] && f[k] && <button className="btn btn-outline btn-xs" onClick={() => show(k)}><Eye /> Preview</button>}
                  {docs[k] && <a className="btn btn-outline btn-xs" href={docs[k].url} download={f[k]?.original_name || k}>Download</a>}
                </span>
              </div>
              {!f[k] ? <p className="tiny muted">Not uploaded</p>
                : docs[k] ? (docs[k].type === 'application/pdf'
                  ? <iframe title={FILE_LABEL[k]} className="faira-doc-frame" src={docs[k].url} />
                  : <img alt={FILE_LABEL[k]} className="faira-doc-frame" src={docs[k].url} />)
                  : <p className="tiny muted">{f[k].original_name}</p>}
            </div>
          ))}
        </section>
      </div>

      {spec && (
        <Modal title={spec.title} onClose={() => setDialog(null)}
               footer={<>
                 <button className="btn btn-outline" onClick={() => setDialog(null)}>Cancel</button>
                 <button className={`btn ${spec.danger ? 'btn-dark' : 'btn-primary'}`} disabled={busy || (spec.required && text.trim().length < 5)}
                         onClick={() => act(dialog, { [spec.field]: text.trim() || undefined })}>{busy ? 'Saving…' : spec.cta}</button>
               </>}>
          <label className="small strong" htmlFor="faira-note">{spec.label}</label>
          <textarea id="faira-note" className="textarea mt-1" rows={4} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          {err && <div className="mt-2"><Notice type="err">{err}</Notice></div>}
        </Modal>
      )}
    </div>
  );
}
