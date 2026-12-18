import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Notice } from '../ui.jsx';
import { download, matchFiles, IMPORT_STATUS } from '../../utils/bulkImport.js';
import { shortDate } from '../../utils/format.js';

const ROW = { imported: ['Imported', 'badge-green'], failed: ['Failed', 'badge-red'], skipped: ['Left out', 'badge-outline'] };
const HEADLINE = { completed: 'Import completed', partial: 'Import partly completed', failed: 'Import failed' };

/** Pictures and documents the workbook named, uploaded one at a time. */
function Files({ batch, onChanged }) {
  const toast = useToast();
  const many = useRef(null);
  const [progress, setProgress] = useState(null);
  const [problems, setProblems] = useState([]);
  const waiting = batch.files.filter((f) => f.status === 'awaiting');

  async function send(pairs, unmatched = []) {
    const failed = unmatched.map((f) => `${f.name}: the workbook names no file like this`);
    setProblems(failed);
    for (const [n, { item, file }] of pairs.entries()) {
      setProgress({ done: n, of: pairs.length, name: file.name });
      const body = new FormData();
      body.append('file', file);
      try {
        await api.post(`/property-imports/${batch.id}/files/${item.id}`, body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 });
      } catch (e) {
        failed.push(`${file.name}: ${errMsg(e, 'upload failed')}`);
        setProblems([...failed]);
      }
    }
    setProgress(null);
    if (pairs.length) toast.info(`${pairs.length - (failed.length - unmatched.length)} of ${pairs.length} file(s) attached`);
    await onChanged();
  }

  if (!batch.files.length) return null;
  return (
    <section className="card card-p" data-files>
      <div className="row-between">
        <div>
          <h3>Pictures and documents</h3>
          <p className="muted small mt-1">{waiting.length ? `${waiting.length} file(s) named in your workbook are still to be uploaded.` : 'Every named file of the imported properties has been attached.'} Documents are stored privately.</p>
        </div>
        {waiting.length > 0 && (
          <button type="button" className="btn btn-dark btn-sm" disabled={!!progress} onClick={() => many.current?.click()}>Choose files</button>
        )}
        <input ref={many} type="file" hidden multiple accept="image/*,.pdf" data-many onChange={(e) => { const { pairs, unmatched } = matchFiles(batch.files, [...e.target.files]); e.target.value = ''; send(pairs, unmatched); }} />
      </div>
      {progress && (
        <div className="mt-2" role="status">
          <div className="tiny muted">Uploading {progress.done + 1} of {progress.of}: {progress.name}</div>
          <div className="bi-bar"><i style={{ width: `${(progress.done / progress.of) * 100}%` }} /></div>
        </div>
      )}
      {problems.length > 0 && <ul className="bi-issues mt-2">{problems.map((p) => <li key={p} className="error">{p}</li>)}</ul>}
      <ul className="bi-files mt-2">
        {batch.files.map((f) => (
          <li key={f.id}>
            <span style={{ minWidth: 0, flex: 1 }}>
              <b className="small clamp-1">{f.file_name}</b>
              <small className="tiny muted">{f.key}{f.unit_number ? ` · unit ${f.unit_number}` : ''} · {f.label}{f.reference ? ` · ${f.reference}` : ''}</small>
            </span>
            {f.status === 'attached' ? <span className="badge badge-green">Attached</span> : (
              <label className="btn btn-xs btn-outline">
                Upload
                <input type="file" hidden disabled={!!progress} accept={f.kind === 'image' ? 'image/*' : 'image/*,.pdf'}
                       onChange={(e) => { const file = e.target.files[0]; e.target.value = ''; if (file) send([{ item: f, file }]); }} />
              </label>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ResultStep({ batch, onRetry, onChanged, retrying }) {
  const toast = useToast();
  const imported = batch.results.filter((r) => r.status === 'imported');
  const first = imported[0]?.property;
  const [label, cls] = IMPORT_STATUS[batch.status];

  return (
    <div className="stack bi-enter">
      <section className={`card card-p bi-result ${batch.status}`} role="status" data-result={batch.status}>
        <div className="bi-mark" aria-hidden="true">{batch.status === 'completed' ? '✓' : '!'}</div>
        <div style={{ flex: 1 }}>
          <h3>{batch.stalled ? 'Import interrupted' : HEADLINE[batch.status]}</h3>
          <p className="muted small">Reference <b>{batch.reference}</b> · {shortDate(batch.completed_at || batch.confirmed_at)} · <span className={`badge ${cls}`}>{label}</span></p>
        </div>
        {batch.can_retry && <button type="button" className="btn btn-primary" disabled={retrying} onClick={onRetry}>{retrying ? 'Retrying…' : 'Retry the rest'}</button>}
      </section>

      <div className="bi-cards">
        {[['Imported properties', batch.imported_properties, 'ok'], ['Imported units', batch.imported_units, 'ok'], ['Failed properties', batch.failed_properties, batch.failed_properties ? 'bad' : ''],
          ['Units not imported', Math.max(0, batch.totals.units - batch.imported_units)], ['Left out', batch.skipped_properties], ['Warnings', batch.totals.warnings, batch.totals.warnings ? 'warn' : '']]
          .map(([name, value, tone]) => <div key={name} className={`card bi-card ${tone || ''}`} data-card={name}><b>{value}</b><span>{name}</span></div>)}
      </div>

      {imported.length > 0 && <Notice type="info">Imported listings are under admin verification and not public. You can keep editing them and design their microsites meanwhile.</Notice>}

      <section className="card card-p">
        <ul className="bi-files">
          {batch.results.map((r) => (
            <li key={`${r.key}-${r.row}`} data-row={r.key}>
              <span style={{ minWidth: 0, flex: 1 }}>
                <b className="small clamp-1">{r.title}</b>
                <small className="tiny muted">Row {r.row} · {r.key}{r.units ? ` · ${r.units} units` : ''}{r.message ? ` · ${r.message}` : ''}</small>
              </span>
              <span className={`badge ${ROW[r.status][1]}`}>{ROW[r.status][0]}</span>
              {r.status === 'imported' && (
                <>
                  <Link className="btn btn-xs btn-outline" to={`/dashboard/property/${r.property}/status`}>Open</Link>
                  {r.units > 0 && <Link className="btn btn-xs btn-outline" to={`/dashboard/property/${r.property}/units`}>Units</Link>}
                  <Link className="btn btn-xs btn-outline" to={`/dashboard/microsites/new?propertyId=${r.property}`}>Microsite</Link>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>

      <Files batch={batch} onChanged={onChanged} />

      <div className="row wrap">
        <Link to="/dashboard/properties" className="btn btn-primary">View Imported Properties</Link>
        {first && <Link to={`/dashboard/property/${first}/edit`} className="btn btn-outline">Continue Property Setup</Link>}
        {first && <Link to={`/dashboard/microsites/new?propertyId=${first}`} className="btn btn-outline">Continue Microsite Design</Link>}
        <Link to="/dashboard/property/imports" className="btn btn-ghost">View Import History</Link>
        {batch.issues.length + batch.failed_properties > 0 && <button type="button" className="btn btn-ghost" onClick={() => download(api, `/property-imports/${batch.id}/errors`, 'import-errors.xlsx').catch(() => toast.error('The report could not be downloaded'))}>Download error report</button>}
      </div>
    </div>
  );
}
