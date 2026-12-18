import { useRef, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Notice } from '../ui.jsx';
import { Document, Upload, X } from '../Icons.jsx';
import { fileSize } from '../../utils/bulkImport.js';
import { fileProblem } from '../../utils/auctionImport.js';

export default function UploadStep({ onUploaded, onBack }) {
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const [sent, setSent] = useState(null); // percent uploaded, or null when idle
  const [error, setError] = useState('');
  const busy = sent !== null;

  const choose = (list) => {
    if (busy || !list?.length) return;
    if (list.length > 1) { setError('Upload one file at a time.'); return; }
    const problem = fileProblem(list[0]);
    setError(problem);
    setFile(problem ? null : list[0]);
  };

  async function send() {
    const body = new FormData();
    body.append('file', file);
    setSent(0); setError('');
    try {
      const { data } = await api.post('/bank-auction-imports', body, {
        headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000,
        onUploadProgress: (e) => e.total && setSent(Math.round((e.loaded / e.total) * 100)),
      });
      onUploaded(data.data);
    } catch (e) {
      setError(errMsg(e, 'The file could not be read'));
      setSent(null);
    }
  }

  return (
    <div className="stack bi-enter">
      <section className="card card-p">
        <h3>2. Upload your file</h3>
        <div
          className={`uploader bi-drop mt-2 ${drag ? 'drag' : ''}`}
          role="button" tabIndex={0} aria-label="Upload an Excel or CSV file"
          onClick={() => !busy && input.current?.click()}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files); }}
        >
          <Upload />
          <div className="strong">Drag your file here, or click to browse</div>
          <div className="tiny muted">.xlsx or .csv · up to 5 MB · 500 rows</div>
          <input ref={input} type="file" hidden accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { choose(e.target.files); e.target.value = ''; }} />
        </div>

        {file && (
          <div className="bi-file mt-2">
            <Document />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="strong small clamp-1">{file.name}</div>
              <div className="tiny muted">{fileSize(file.size)}</div>
            </div>
            <button type="button" className="btn btn-xs btn-outline" disabled={busy} onClick={() => input.current?.click()}>Replace</button>
            <button type="button" className="btn btn-xs btn-ghost" disabled={busy} aria-label="Remove file" onClick={() => { setFile(null); setError(''); }}><X /></button>
          </div>
        )}
        {busy && (
          <div className="mt-2" role="status">
            <div className="tiny muted">{sent < 100 ? `Uploading… ${sent}%` : 'Uploaded. Reading and checking every row…'}</div>
            <div className={`bi-bar ${sent >= 100 ? 'busy' : ''}`}><i style={{ width: `${sent}%` }} /></div>
          </div>
        )}
        {error && <div className="mt-2"><Notice type="err">{error}</Notice></div>}
        <div className="row-between mt-2">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onBack}>Back</button>
          <button type="button" className="btn btn-primary" disabled={!file || busy} onClick={send}>{busy ? 'Checking…' : 'Upload and check'}</button>
        </div>
        <p className="tiny muted mt-1">Nothing is imported yet. You review the result and confirm first.</p>
      </section>
    </div>
  );
}
