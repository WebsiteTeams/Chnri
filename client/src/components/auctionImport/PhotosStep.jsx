import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Notice } from '../ui.jsx';
import { Camera, Upload } from '../Icons.jsx';
import { fileSize } from '../../utils/bulkImport.js';

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const IMAGE = /\.(jpe?g|png|webp)$/i;

/**
 * After an import: the picture files the sheet named for each listing. The person selects them from
 * their computer; each is matched to its listing by file name and uploaded.
 */
export default function PhotosStep({ batch }) {
  const input = useRef(null);
  const [items, setItems] = useState(null);
  const [files, setFiles] = useState([]);
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState(null); // { done, of }
  const [problems, setProblems] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(() => api.get(`/bank-auction-imports/${batch.id}/images`).then((r) => setItems(r.data.data)).catch((e) => setError(errMsg(e))), [batch.id]);
  useEffect(() => { load(); }, [load]);

  // pictures from the ZIP are attached already; this step is for listings still waiting for some
  if (!items || items.length === 0 || (batch.zipName && items.every((i) => i.attached))) return null;
  const waiting = items.filter((i) => !i.attached && i.open);
  const pairs = waiting.map((item) => ({ item, file: files.find((f) => same(f.name, item.fileName)) })).filter((p) => p.file);
  const unmatched = files.filter((f) => !waiting.some((i) => same(i.fileName, f.name)));
  const busy = progress !== null;

  const choose = (list) => {
    const picked = [...list].filter((f) => IMAGE.test(f.name));
    setFiles((cur) => [...cur.filter((c) => !picked.some((p) => same(p.name, c.name))), ...picked]);
    setProblems([]);
  };

  async function send() {
    setProgress({ done: 0, of: pairs.length }); setProblems([]); setError('');
    const failed = [];
    for (const [i, { item, file }] of pairs.entries()) {
      const body = new FormData();
      body.append('row', String(item.row));
      body.append('file', file);
      try { await api.post(`/bank-auction-imports/${batch.id}/images`, body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }); }
      catch (e) { failed.push(`Row ${item.row}, ${item.fileName}: ${errMsg(e)}`); }
      setProgress({ done: i + 1, of: pairs.length });
    }
    setProblems(failed); setProgress(null); setFiles([]);
    await load();
  }

  return (
    <section className="card card-p bi-enter">
      <h3><Camera style={{ width: 20, height: 20, verticalAlign: '-4px' }} /> Add the pictures</h3>
      <p className="muted small mt-1">Your sheet names picture files for {new Set(items.map((i) => i.row)).size} listing{new Set(items.map((i) => i.row)).size === 1 ? '' : 's'}. Select those files from your computer; each is attached to its listing by name. {waiting.length ? `${waiting.length} still to add.` : 'All are attached.'}</p>

      {waiting.length > 0 && (
        <div
          className={`uploader bi-drop mt-2 ${drag ? 'drag' : ''}`} role="button" tabIndex={0} aria-label="Select picture files"
          onClick={() => !busy && input.current?.click()}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy) choose(e.dataTransfer.files); }}
        >
          <Upload />
          <div className="strong">Drag the picture files here, or click to choose them</div>
          <div className="tiny muted">JPG, PNG or WebP · up to 5 MB each · you can pick many at once</div>
          <input ref={input} type="file" hidden multiple accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onChange={(e) => { choose(e.target.files); e.target.value = ''; }} />
        </div>
      )}

      <div className="table-wrap mt-2">
        <table className="tbl bi-tbl">
          <thead><tr><th>Row</th><th>Listing</th><th>File named in the sheet</th><th>Status</th></tr></thead>
          <tbody>
            {items.map((i) => {
              const picked = files.find((f) => same(f.name, i.fileName));
              return (
                <tr key={`${i.row}-${i.fileName}`}>
                  <td className="strong">{i.row}</td>
                  <td className="small">{i.title || '—'}</td>
                  <td className="small">{i.fileName}</td>
                  <td>
                    {i.attached ? <span className="badge badge-green">Attached</span>
                      : !i.open ? <span className="badge badge-outline">Closed for edits</span>
                        : picked ? <span className="badge badge-blue">Selected · {fileSize(picked.size)}</span>
                          : <span className="badge badge-amber">Waiting for the file</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {unmatched.length > 0 && <div className="mt-2"><Notice type="info">{unmatched.length} selected file{unmatched.length === 1 ? ' is' : 's are'} not named in your sheet and will be skipped: {unmatched.map((f) => f.name).slice(0, 6).join(', ')}{unmatched.length > 6 ? '…' : ''}</Notice></div>}
      {problems.length > 0 && <div className="mt-2"><Notice type="err"><b>Some pictures were not added:</b><ul className="bi-notes">{problems.map((p) => <li key={p}>{p}</li>)}</ul></Notice></div>}
      {error && <div className="mt-2"><Notice type="err">{error}</Notice></div>}
      {busy && <div className="mt-2" role="status"><div className="tiny muted">Uploading {progress.done} of {progress.of}…</div><div className="bi-bar"><i style={{ width: `${progress.of ? (progress.done / progress.of) * 100 : 0}%` }} /></div></div>}

      {waiting.length > 0 && (
        <div className="row-between mt-2">
          <span className="tiny muted">{pairs.length} of {waiting.length} matched. You can come back to this page from your Import History to add the rest.</span>
          <button type="button" className="btn btn-primary" disabled={!pairs.length || busy} onClick={send}>{busy ? 'Uploading…' : `Upload ${pairs.length} picture${pairs.length === 1 ? '' : 's'}`}</button>
        </div>
      )}
    </section>
  );
}
