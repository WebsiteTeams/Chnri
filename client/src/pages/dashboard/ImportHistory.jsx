import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { Empty, LoadError, PageLoader } from '../../components/ui.jsx';
import { IMPORT_STATUS } from '../../utils/bulkImport.js';
import { shortDate } from '../../utils/format.js';

export default function ImportHistory() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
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
              <thead><tr><th>Import ID</th><th>File</th><th>Date</th><th>In file</th><th>Imported</th><th>Failed</th><th>Left out</th><th>Status</th><th aria-label="Open" /></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const [label, cls] = r.stalled ? ['Interrupted', 'badge-amber'] : IMPORT_STATUS[r.status];
                  return (
                    <tr key={r.id}>
                      <td className="strong nowrap">{r.reference}</td>
                      <td>{r.file_name}</td>
                      <td className="nowrap">{shortDate(r.created_at)}{r.completed_at && <div className="tiny muted">done {shortDate(r.completed_at)}</div>}</td>
                      <td className="nowrap">{r.totals.properties} properties · {r.totals.units} units</td>
                      <td className="nowrap">{r.imported_properties} · {r.imported_units} units</td>
                      <td>{r.failed_properties}</td>
                      <td>{r.skipped_properties}</td>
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
