import { useRef, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Notice } from '../ui.jsx';
import { Document, Upload, X } from '../Icons.jsx';
import { download, fileSize, workbookProblem } from '../../utils/bulkImport.js';

const TEMPLATE = 'RNI_Bulk_Property_Import_Template.xlsx';

export default function UploadStep({ onChecked }) {
  const toast = useToast();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const [sent, setSent] = useState(null); // percent of the upload, or null when idle
  const [error, setError] = useState('');
  const [issues, setIssues] = useState([]);
  const busy = sent !== null;

  const choose = (list) => {
    if (busy || !list?.length) return;
    setIssues([]);
    if (list.length > 1) { setError('Upload one workbook at a time.'); return; }
    const problem = workbookProblem(list[0]);
    setError(problem);
    setFile(problem ? null : list[0]);
  };

  async function check() {
    const body = new FormData();
    body.append('file', file);
    setSent(0); setError(''); setIssues([]);
    try {
      const { data } = await api.post('/property-imports/analyze', body, {
        headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000,
        onUploadProgress: (e) => e.total && setSent(Math.round((e.loaded / e.total) * 100)),
      });
      onChecked(data.data);
    } catch (e) {
      setError(errMsg(e, 'The file could not be checked'));
      setIssues(e.response?.data?.issues || []);
      setSent(null);
    }
  }

  const getTemplate = () => download(api, '/property-imports/template', TEMPLATE).catch(() => toast.error('The template could not be downloaded'));

  return (
    <div className="stack bi-enter">
      <section className="card card-p bi-intro">
        <div>
          <h3>Start from the template</h3>
          <p className="muted small mt-1">One row per property on <b>Properties</b>. Put each flat of a building on <b>Units</b>, linked by the building&apos;s key. Picture and document files are uploaded after the import.</p>
        </div>
        <button type="button" className="btn btn-outline" onClick={getTemplate}><Document /> Download Template</button>
      </section>

      <section className="card card-p">
        <div
          className={`uploader bi-drop ${drag ? 'drag' : ''}`}
          role="button" tabIndex={0} aria-label="Upload Excel workbook"
          onClick={() => !busy && input.current?.click()}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files); }}
        >
          <Upload />
          <div className="strong">Upload Excel: drag your workbook here or click to browse</div>
          <div className="tiny muted">.xlsx only · up to 5 MB · 200 properties, 1000 units</div>
          <input ref={input} type="file" hidden accept=".xlsx" data-workbook onChange={(e) => { choose(e.target.files); e.target.value = ''; }} />
        </div>

        {file && (
          <div className="bi-file mt-2" data-chosen>
            <Document />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="strong small clamp-1">{file.name}</div>
              <div className="tiny muted">{fileSize(file.size)}</div>
            </div>
            <button type="button" className="btn btn-xs btn-outline" disabled={busy} onClick={() => input.current?.click()}>Replace</button>
            <button type="button" className="btn btn-xs btn-ghost" disabled={busy} aria-label="Remove file" onClick={() => { setFile(null); setError(''); setIssues([]); }}><X /></button>
          </div>
        )}

        {busy && (
          <div className="mt-2" role="status">
            <div className="tiny muted">{sent < 100 ? `Uploading… ${sent}%` : 'Uploaded. Checking every row…'}</div>
            <div className={`bi-bar ${sent >= 100 ? 'busy' : ''}`}><i style={{ width: `${sent}%` }} /></div>
          </div>
        )}
        {error && <div className="mt-2"><Notice type="err">{error}</Notice></div>}
        {issues.length > 0 && (
          <ul className="bi-issues mt-2">
            {issues.map((i, n) => <li key={n} className="error"><b>{i.sheet}{i.row ? ` · row ${i.row}` : ''}</b> {i.message}</li>)}
          </ul>
        )}
        <div className="row mt-2" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-primary" disabled={!file || busy} onClick={check}>{busy ? 'Checking…' : 'Check workbook'}</button>
        </div>
        <p className="tiny muted mt-1">Checking creates nothing. You review the result and confirm first.</p>
      </section>
    </div>
  );
}
