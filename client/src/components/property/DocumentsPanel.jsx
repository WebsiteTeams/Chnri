import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Field, LoadError, Notice } from '../ui.jsx';
import { shortDate } from '../../utils/format.js';
import { DOCUMENT_STATUS, DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, openDocument, uploadDocument } from './documents.js';

/** A saved listing's legal documents. `actions(doc)` adds the reviewer's
 *  controls; `onChange` lets the page around it refresh. */
export default function DocumentsPanel({ propertyId, actions, onChange, version = 0, canRemove = true }) {
  const toast = useToast();
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [type, setType] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(null);
  const [failed, setFailed] = useState('');

  const load = useCallback(() => api.get(`/properties/${propertyId}/documents`)
    .then((r) => { setState(r.data); setError(''); })
    .catch((e) => setError(errMsg(e))), [propertyId]);
  useEffect(() => { load(); }, [load, version]);

  async function upload() {
    if (!type || !file) { setFailed('Choose the type of document and a file'); return; }
    if (file.size > MAX_DOCUMENT_BYTES) { setFailed('Documents can be up to 8 MB'); return; }
    setFailed(''); setProgress(0);
    try {
      await uploadDocument(propertyId, { type, file, expiresOn }, setProgress);
      toast.success('Document uploaded');
      setFile(null); setType(''); setExpiresOn('');
      await load();
      onChange?.();
    } catch (e) {
      setFailed(errMsg(e, 'The upload did not finish. Press Upload to try again.'));
    } finally { setProgress(null); }
  }

  async function remove(doc) {
    if (!window.confirm(`Remove "${doc.label}"?`)) return;
    try { await api.delete(`/properties/${propertyId}/documents/${doc.id}`); await load(); onChange?.(); } catch (e) { toast.error(errMsg(e)); }
  }

  if (error) return <LoadError title="We could not load the documents" message={error} onRetry={load} />;
  if (!state) return <p className="muted small">Loading documents…</p>;
  const missing = state.required.filter((r) => !state.data.some((d) => d.type === r.type && d.status !== 'rejected'));

  return (
    <div className="stack" style={{ gap: 14 }}>
      <p className="tiny muted">Documents are stored privately. Only you and RNI&apos;s reviewers can open them; buyers never see them.</p>
      {missing.length > 0 && <Notice type="info">Still needed: {missing.map((m) => m.label).join(', ')}.</Notice>}

      {state.data.length === 0 ? <p className="muted small">No documents uploaded yet.</p> : (
        <ul className="doc-list">
          {state.data.map((doc) => {
            const [label, cls] = DOCUMENT_STATUS[doc.status] || [doc.status, 'badge-outline'];
            return (
              <li key={doc.id}>
                <div style={{ minWidth: 0 }}>
                  <div className="strong">{doc.label} <span className={`badge ${cls}`}>{label}</span></div>
                  <div className="tiny muted clamp-1">
                    {doc.original_name} · uploaded {shortDate(doc.uploaded_at)}
                    {doc.expires_on ? ` · expires ${shortDate(doc.expires_on)}` : ''}
                    {doc.verified_by ? ` · verified by ${doc.verified_by}` : ''}
                  </div>
                  {doc.note && <div className="tiny err-text">{doc.note}</div>}
                  {doc.remarks && <div className="tiny muted">Reviewer remark: {doc.remarks}</div>}
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  <button type="button" className="btn btn-xs btn-outline" onClick={() => openDocument(propertyId, doc.id).catch((e) => toast.error(errMsg(e, 'Could not open the document')))}>View</button>
                  {actions?.(doc)}
                  {canRemove && doc.status !== 'verified' && <button type="button" className="btn btn-xs btn-ghost" onClick={() => remove(doc)}>Remove</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="doc-add">
        <Field label="Type of document">
          <select className="select" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Select</option>
            {DOCUMENT_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="File" hint="PDF, JPG, PNG or WEBP · up to 8 MB">
          <input className="input" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" key={file ? 'chosen' : 'empty'}
                 onChange={(e) => setFile(e.target.files[0] || null)} />
        </Field>
        <Field label="Expiry date" hint="Only if it has one">
          <input className="input" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
        </Field>
        <button type="button" className="btn btn-dark" onClick={upload} disabled={progress !== null}>
          {progress !== null ? `Uploading ${progress}%` : 'Upload'}
        </button>
      </div>
      {failed && <Notice type="err">{failed}</Notice>}
    </div>
  );
}
