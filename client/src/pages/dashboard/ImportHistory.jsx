import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Empty, LoadError, PageLoader } from '../../components/ui.jsx';
import { IMPORT_STATUS, download, fileSize } from '../../utils/bulkImport.js';
import { shortDate } from '../../utils/format.js';

export default function ImportHistory() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const toast = useToast();
  const get = (r, kind, name) => download(api, `/property-imports/${r.id}/originals/${kind}`, name).catch(() => toast.error('The file could not be downloaded'));
  const load = useCallback(() => {
    setError('');
    api.get('/property-imports').then((r) => setRows(r.data.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  if (error && !rows) return <LoadError title="We could not load your imports" message={error} onRetry={load} />;
  if (!rows) return <PageLoader label="Loading imports…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between">
        <h2>Import history</h2>
        <Link to="/dashboard/property/import" className="btn btn-primary btn-sm">Bulk Import Properties</Link>
      </div>
      {!rows.length ? <Empty title="No imports yet">Upload a workbook to add many properties at once.</Empty> : (
        <section className="card card-p">
          <div className="table-wrap">
            <table className="tbl bi-tbl">
              <thead><tr><th>Import ID</th><th>File</th><th>Date</th><th>In file</th><th>Imported</th><th>Failed</th><th>Left out</th><th>ZIP check</th><th>Status</th><th aria-label="Open" /></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const [label, cls] = r.stalled ? ['Interrupted', 'badge-amber'] : IMPORT_STATUS[r.status];
                  return (
                    <tr key={r.id}>
                      <td className="strong nowrap">{r.reference}</td>
                      <td>
                        {r.file_name}{r.file_size ? <span className="tiny muted"> · {fileSize(r.file_size)}</span> : null}
                        {r.zip_name && <div className="tiny muted">{r.zip_name} · {fileSize(r.zip_size)}</div>}
                        {r.originals_kept && (
                          <div className="row" style={{ gap: 6 }}>
                            <button type="button" className="btn btn-xs btn-ghost" onClick={() => get(r, 'excel', r.file_name)}>Excel</button>
                            <button type="button" className="btn btn-xs btn-ghost" onClick={() => get(r, 'zip', r.zip_name)}>ZIP</button>
                          </div>
                        )}
                      </td>
                      <td className="nowrap">{shortDate(r.created_at)}{r.completed_at && <div className="tiny muted">done {shortDate(r.completed_at)}</div>}</td>
                      <td className="nowrap">{r.totals.properties} properties · {r.totals.units} units</td>
                      <td className="nowrap">{r.imported_properties} · {r.imported_units} units</td>
                      <td>{r.failed_properties}</td>
                      <td>{r.skipped_properties}</td>
                      <td className="small">
                        {r.zip ? (
                          <>
                            {r.zip.total_files} files · {r.zip.valid_media} media · {r.zip.valid_documents} documents
                            <div className="tiny muted">{r.zip.missing_references} missing · {r.zip.unreferenced_files} unreferenced · {r.validation === 'passed' ? 'passed' : r.validation === 'failed' ? 'failed' : 'passed in part'}</div>
                          </>
                        ) : '—'}
                      </td>
                      <td><span className={`badge ${cls}`}>{label}</span>{r.files_awaiting > 0 && <div className="tiny muted">{r.files_awaiting} file(s) to upload</div>}</td>
                      <td><Link className="btn btn-xs btn-outline" to={`/dashboard/property/import?batch=${r.id}`}>Open</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
