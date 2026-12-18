import { Fragment, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, LoadError, Pagination, PageLoader } from '../../../components/ui.jsx';
import { Document } from '../../../components/Icons.jsx';
import { download } from '../../../utils/bulkImport.js';
import ZipSummary from '../../../components/import/ZipSummary.jsx';
import { BATCH_STATUS, FILTERS, ROW_STATUS, rupees } from '../../../utils/auctionImport.js';
import { VERIFICATION_STATUS } from '../../../utils/bankAuction.js';

const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '—');
const Status = ({ set, value }) => { const [label, cls] = set[value] || [value, 'badge-outline']; return <span className={`badge ${cls}`}>{label}</span>; };

/** /dashboard/admin/bank-auction-imports[/:id]: every bulk import, with the data as it was submitted. */
export default function AdminBankAuctionImports() {
  const { id } = useParams();
  return id ? <Detail id={id} /> : <List />;
}

function List() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    api.get('/admin/bank-auctions/imports', { params: { page, limit: 20, q: q || undefined } }).then((r) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, [page, q]);
  if (error) return <LoadError title="We could not load the imports" message={error} onRetry={() => setPage((p) => p)} />;
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div><h2>Bank auction imports</h2><p className="muted small mt-1">Bulk uploads by listers. Imported listings still go through the normal verification.</p></div>
        <Link to="/dashboard/admin/bank-auctions" className="btn btn-outline btn-sm">All bank auction listings</Link>
      </div>
      <input className="input" style={{ maxWidth: 360 }} placeholder="Search file name or batch ID" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search imports" />
      {!data ? <PageLoader label="Loading imports…" /> : data.data.length === 0 ? <Empty icon={Document} title="No imports yet" /> : (
        <section className="card">
          <div className="table-wrap">
            <table className="tbl bi-tbl">
              <thead><tr><th>Batch ID</th><th>File</th><th>Uploaded by</th><th>Date</th><th>Rows</th><th>Imported</th><th>Invalid</th><th>Duplicates</th><th>Failed</th><th>Status</th><th /></tr></thead>
              <tbody>
                {data.data.map((b) => (
                  <tr key={b.id}>
                    <td className="strong nowrap small">{b.reference}</td>
                    <td className="small" style={{ maxWidth: 200, overflowWrap: 'anywhere' }}>{b.fileName}</td>
                    <td className="small">{b.uploadedBy?.name || '—'}<div className="tiny muted">{b.uploadedBy?.email}</div></td>
                    <td className="small nowrap">{when(b.uploadedAt)}</td>
                    <td>{b.totals.rows}</td><td>{b.totals.imported}</td><td>{b.totals.invalid}</td><td>{b.totals.duplicate}</td><td>{b.totals.failed}</td>
                    <td><Status set={BATCH_STATUS} value={b.status} /></td>
                    <td><Link to={`/dashboard/admin/bank-auction-imports/${b.id}`} className="btn btn-xs btn-dark">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-p"><Pagination page={data.page} pages={data.pages} onChange={setPage} /></div>
        </section>
      )}
    </div>
  );
}

function Detail({ id }) {
  const toast = useToast();
  const [batch, setBatch] = useState(null);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => { api.get(`/admin/bank-auctions/imports/${id}`).then((r) => setBatch(r.data.data)).catch((e) => setError(errMsg(e))); }, [id]);
  useEffect(() => {
    setRows(null);
    api.get(`/admin/bank-auctions/imports/${id}/rows`, { params: { filter, page, limit: 25 } }).then((r) => setRows(r.data)).catch(() => setRows({ data: [], pages: 1, page: 1 }));
  }, [id, filter, page]);

  if (error) return <LoadError title="We could not load this import" message={error} />;
  if (!batch) return <PageLoader label="Loading import…" />;
  const t = batch.totals;
  const get = () => download(api, `/admin/bank-auctions/imports/${id}/report?format=xlsx`, `${batch.reference}-report.xlsx`).catch(() => toast.error('The report could not be downloaded'));
  const original = (kind, name) => download(api, `/admin/bank-auctions/imports/${id}/originals/${kind}`, name).catch(() => toast.error('The file could not be downloaded'));
  const filters = [...FILTERS, ['imported', 'Imported'], ['failed', 'Failed']];

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div>
          <Link to="/dashboard/admin/bank-auction-imports" className="tiny muted">← All imports</Link>
          <h2 className="mt-1">{batch.reference}</h2>
          <p className="muted small mt-1">{batch.fileName} · uploaded by <b>{batch.uploadedBy?.name}</b> ({batch.uploadedBy?.email}) on {when(batch.uploadedAt)}</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Status set={BATCH_STATUS} value={batch.status} />
          <button type="button" className="btn btn-outline btn-sm" onClick={get}>Download full report</button>
          {batch.originalsKept && <button type="button" className="btn btn-outline btn-sm" onClick={() => original('excel', batch.fileName)}>Uploaded sheet</button>}
          {batch.originalsKept && <button type="button" className="btn btn-outline btn-sm" onClick={() => original('zip', batch.zipName)}>Uploaded ZIP</button>}
          <Link to="/dashboard/admin/bank-auctions?imported=1" className="btn btn-dark btn-sm">Review imported listings</Link>
        </div>
      </div>

      <div className="bi-cards">
        <div className="card bi-card"><b>{t.rows}</b><span>Rows</span></div>
        <div className="card bi-card ok"><b>{t.imported}</b><span>Imported</span></div>
        <div className="card bi-card warn"><b>{t.duplicate}</b><span>Duplicates</span></div>
        <div className="card bi-card bad"><b>{t.invalid}</b><span>Invalid</span></div>
        <div className="card bi-card bad"><b>{t.failed}</b><span>Failed</span></div>
        {Object.entries(batch.verification || {}).map(([k, n]) => <div key={k} className="card bi-card"><b>{n}</b><span>{(VERIFICATION_STATUS[k] || [k])[0]}</span></div>)}
      </div>

      <ZipSummary zip={batch.zip} name={batch.zipName} size={batch.zipSize} />

      <div className="pills">
        {filters.map(([k, label]) => <button key={k} className={`pill ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => { setFilter(k); setPage(1); }}>{label}</button>)}
      </div>

      {!rows ? <div className="skel" style={{ height: 220 }} /> : rows.data.length === 0 ? <Empty icon={Document} title="No rows here" /> : (
        <section className="card">
          <div className="table-wrap">
            <table className="tbl bi-tbl">
              <thead><tr><th>Row</th><th>Bank</th><th>Notice no.</th><th>Property</th><th>Reserve</th><th>Import</th><th>Listing</th><th /></tr></thead>
              <tbody>
                {rows.data.map((r) => (
                  <Fragment key={r.row}>
                    <tr className={r.status === 'invalid' || r.status === 'failed' ? 'bad' : ''}>
                      <td className="strong">{r.row}</td>
                      <td className="small">{r.values.bank_name || '—'}</td>
                      <td className="small nowrap">{r.values.notice_number || '—'}</td>
                      <td className="small" style={{ minWidth: 160 }}>{r.values.title || '—'}</td>
                      <td className="small nowrap">{rupees(r.values.reserve_price)}</td>
                      <td><Status set={ROW_STATUS} value={r.status} />{r.details && <div className="tiny muted mt-1">{r.details}</div>}</td>
                      <td className="small">{r.listing ? <><Status set={VERIFICATION_STATUS} value={r.listing.verificationStatus} /><div className="mt-1"><Link to={`/dashboard/admin/bank-auctions/${r.listing.id}`} className="tiny" style={{ textDecoration: 'underline' }}>Open listing</Link></div></> : '—'}</td>
                      <td><button type="button" className="btn btn-xs btn-outline" aria-expanded={open === r.row} onClick={() => setOpen(open === r.row ? null : r.row)}>{open === r.row ? 'Hide' : 'Original data'}</button></td>
                    </tr>
                    {open === r.row && (
                      <tr><td colSpan={8}>
                        <p className="tiny muted mb-1">Exactly as uploaded</p>
                        <dl className="bi-orig">
                          {Object.entries(r.original).filter(([, v]) => v !== '').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                        </dl>
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-p"><Pagination page={rows.page} pages={rows.pages} onChange={setPage} /></div>
        </section>
      )}
    </div>
  );
}
