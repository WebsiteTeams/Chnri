import { useRef, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Notice } from '../ui.jsx';
import { Document, Upload, X } from '../Icons.jsx';
import { fileSize, zipProblem } from '../../utils/bulkImport.js';

function Slot({ name, title, hint, accept, problem, file, busy, onChoose, onClear }) {
  const input = useRef(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState('');

  const choose = (list) => {
    if (busy || !list?.length) return;
    if (list.length > 1) { setError('Choose one file.'); return; }
    const wrong = problem(list[0]);
    setError(wrong);
    onChoose(wrong ? null : list[0]);
  };

  return (
    <div data-slot={name} style={{ minWidth: 0 }}>
      <div
        className={`uploader bi-drop ${drag ? 'drag' : ''}`}
        role="button" tabIndex={0} aria-label={title}
        onClick={() => !busy && input.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files); }}
      >
        <Upload />
        <div className="strong">{title}</div>
        <div className="tiny muted">{hint}</div>
        <input ref={input} type="file" hidden accept={accept} data-input={name} onChange={(e) => { choose(e.target.files); e.target.value = ''; }} />
      </div>
      {file && (
        <div className="bi-file mt-2" data-chosen={name}>
          <Document />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="strong small clamp-1">{file.name}</div>
            <div className="tiny muted">{fileSize(file.size)} · selected</div>
          </div>
          <button type="button" className="btn btn-xs btn-outline" disabled={busy} onClick={() => input.current?.click()}>Replace</button>
          <button type="button" className="btn btn-xs btn-ghost" disabled={busy} aria-label={`Clear ${name} file`} onClick={() => { onClear(); setError(''); }}><X /></button>
        </div>
      )}
      {error && <div className="mt-2"><Notice type="err">{error}</Notice></div>}
    </div>
  );
}

/**
 * The two uploads of an import: the Excel/CSV file and the ZIP. With `replace`,
 * either one may be given and the other is kept by the server.
 */
export default function TwoUploads({ sheet: spec, url, method = 'post', replace = false, submitLabel, onDone, extra }) {
  const [sheet, setSheet] = useState(null);
  const [zip, setZip] = useState(null);
  const [sent, setSent] = useState(null); // percent uploaded, or null when idle
  const [error, setError] = useState('');
  const [issues, setIssues] = useState([]);
  const busy = sent !== null;
  const ready = replace ? sheet || zip : sheet && zip;
  const reset = () => { setError(''); setIssues([]); };

  async function send() {
    const body = new FormData();
    if (sheet) body.append('file', sheet);
    if (zip) body.append('archive', zip);
    setSent(0); reset();
    try {
      const { data } = await api.request({
        url, method, data: body, headers: { 'Content-Type': 'multipart/form-data' }, timeout: 600000,
        onUploadProgress: (e) => e.total && setSent(Math.round((e.loaded / e.total) * 100)),
      });
      setSent(null); setSheet(null); setZip(null);
      onDone(data.data);
    } catch (e) {
      setError(errMsg(e, 'The files could not be checked'));
      setIssues(e.response?.data?.issues || []);
      setSent(null);
    }
  }

  return (
    <div>
      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', alignItems: 'start' }}>
        <Slot name="sheet" title={spec.title} hint={spec.hint} accept={spec.accept} problem={spec.problem} file={sheet} busy={busy}
              onChoose={(f) => { setSheet(f); reset(); }} onClear={() => { setSheet(null); reset(); }} />
        <Slot name="zip" title="ZIP of pictures and documents" hint=".zip with media/ and documents/ folders · up to 100 MB" accept=".zip,application/zip"
              problem={zipProblem} file={zip} busy={busy} onChoose={(f) => { setZip(f); reset(); }} onClear={() => { setZip(null); reset(); }} />
      </div>

      {busy && (
        <div className="mt-2" role="status">
          <div className="tiny muted">{sent < 100 ? `Uploading… ${sent}%` : 'Uploaded. Unpacking the ZIP and checking every row…'}</div>
          <div className={`bi-bar ${sent >= 100 ? 'busy' : ''}`}><i style={{ width: `${sent}%` }} /></div>
        </div>
      )}
      {error && <div className="mt-2"><Notice type="err">{error}</Notice></div>}
      {issues.length > 0 && (
        <ul className="bi-issues mt-2">
          {issues.map((i, n) => <li key={n} className="error"><b>{i.sheet}{i.row ? ` · row ${i.row}` : ''}</b> {i.message}</li>)}
        </ul>
      )}
      <div className="row-between mt-2">
        <span>{extra}</span>
        <button type="button" className="btn btn-primary" disabled={!ready || busy} onClick={send}>{busy ? 'Checking…' : submitLabel}</button>
      </div>
    </div>
  );
}
