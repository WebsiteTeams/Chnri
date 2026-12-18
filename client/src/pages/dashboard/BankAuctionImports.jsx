import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { Empty, LoadError, Pagination, PageLoader } from '../../components/ui.jsx';
import { Plus, Document } from '../../components/Icons.jsx';
import { BATCH_STATUS } from '../../utils/auctionImport.js';
import { useToast } from '../../context/ToastContext.jsx';
import { download, fileSize } from '../../utils/bulkImport.js';

const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '—');

/** /dashboard/bank-auction-imports: this account's bulk imports and how each ended. */
export default function BankAuctionImports() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const toast = useToast();
  const get = (b, kind, name) => download(api, `/bank-auction-imports/${b.id}/originals/${kind}`, name).catch(() => toast.error('The file could not be downloaded'));
  useEffect(() => {
    setError('');
    api.get('/bank-auction-imports', { params: { page, limit: 20 } }).then((r) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, [page]);

  if (error) return <LoadError title="We could not load your import history" message={error} onRetry={() => setPage((p) => p)} />;
  if (!data) return <PageLoader label="Loading your imports…" />;
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div><h2>Bank auction import history</h2><p className="muted small mt-1">Every file you uploaded, and how it ended.</p></div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Link to="/dashboard/bank-auctions" className="btn btn-outline btn-sm">My listings</Link>
          <Link to="/dashboard/bank-auction-imports/new" className="btn btn-primary btn-sm"><Plus /> New import</Link>
        </div>
      </div>
      {data.data.length === 0 ? (
        <Empty icon={Document} title="No imports yet" action={<Link to="/dashboard/bank-auction-imports/new" className="btn btn-primary"><Plus /> Start a bulk import</Link>}>
          Upload an Excel or CSV file to add many bank auction properties at once.
        </Empty>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table className="tbl bi-tbl">
              <thead><tr><th>Batch ID</th><th>File</th><th>Uploaded</th><th>Rows</th><th>Imported</th><th>Invalid</th><th>Duplicates</th><th>Failed</th><th>ZIP check</th><th>Status</th><th /></tr></thead>
              <tbody>
                {data.data.map((b) => {
                  const [label, cls] = BATCH_STATUS[b.status] || [b.status, 'badge-outline'];
                  return (
                    <tr key={b.id}>
                      <td className="strong nowrap small">{b.reference}</td>
                      <td className="small" style={{ maxWidth: 240, overflowWrap: 'anywhere' }}>
                        {b.fileName}{b.fileSize ? <span className="muted"> · {fileSize(b.fileSize)}</span> : null}
                        {b.zipName && <div className="tiny muted">{b.zipName} · {fileSize(b.zipSize)}</div>}
                        {b.originalsKept && (
                          <div className="row" style={{ gap: 6 }}>
                            <button type="button" className="btn btn-xs btn-ghost" onClick={() => get(b, 'excel', b.fileName)}>Sheet</button>
                            <button type="button" className="btn btn-xs btn-ghost" onClick={() => get(b, 'zip', b.zipName)}>ZIP</button>
                          </div>
                        )}
                      </td>
                      <td className="small nowrap">{when(b.uploadedAt)}</td>
                      <td>{b.totals.rows}</td><td>{b.totals.imported}</td><td>{b.totals.invalid}</td><td>{b.totals.duplicate}</td><td>{b.totals.failed}</td>
                      <td className="small">
                        {b.zip ? (
                          <>
                            {b.zip.total_files} files · {b.zip.valid_media} media · {b.zip.valid_documents} documents
                            <div className="tiny muted">{b.zip.missing_references} missing · {b.zip.unreferenced_files} unreferenced</div>
                          </>
                        ) : '—'}
                      </td>
                      <td><span className={`badge ${cls}`}>{label}</span></td>
                      <td><Link to={`/dashboard/bank-auction-imports/new?batch=${b.id}`} className="btn btn-xs btn-dark">{['uploaded', 'validated'].includes(b.status) ? 'Continue' : 'Open report'}</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="card-p"><Pagination page={data.page} pages={data.pages} onChange={setPage} /></div>
        </section>
      )}
    </div>
  );
}
