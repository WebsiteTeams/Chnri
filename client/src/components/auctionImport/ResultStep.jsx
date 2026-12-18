import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Notice } from '../ui.jsx';
import { download } from '../../utils/bulkImport.js';
import { ROW_STATUS } from '../../utils/auctionImport.js';
import PhotosStep from './PhotosStep.jsx';

const ICON = { completed: '✓', partial: '!', failed: '✕', processing: '…' };

/** Progress while running, then what was imported, skipped and failed. */
export default function ResultStep({ batch, onRetry, retrying }) {
  const toast = useToast();
  const [failed, setFailed] = useState([]);
  const t = batch.totals;
  const done = batch.status !== 'processing' || batch.stalled;
  const skipped = t.invalid + t.duplicate;

  useEffect(() => {
    if (!done || !(t.failed || t.invalid)) { setFailed([]); return; }
    Promise.all(['failed', 'invalid'].map((f) => api.get(`/bank-auction-imports/${batch.id}/rows`, { params: { filter: f, limit: 25 } }).then((r) => r.data.data)))
      .then(([a, b]) => setFailed([...a, ...b])).catch(() => setFailed([]));
  }, [done, batch.id, t.failed, t.invalid, batch.status]);

  const get = (type) => download(api, `/bank-auction-imports/${batch.id}/report?type=${type}&format=xlsx`, `${batch.reference}-${type}.xlsx`).catch(() => toast.error('The report could not be downloaded'));

  if (!done) {
    return (
      <section className="card card-p bi-enter" role="status">
        <h3>Importing…</h3>
        <p className="muted small mt-1">{batch.progress.done} of {batch.progress.of} rows processed. You can leave this page; the import continues and appears in your Import History.</p>
        <div className="bi-bar mt-2"><i style={{ width: `${batch.progress.of ? (batch.progress.done / batch.progress.of) * 100 : 0}%` }} /></div>
      </section>
    );
  }
  const kind = batch.status === 'completed' ? 'completed' : batch.status === 'failed' ? 'failed' : 'partial';
  return (
    <div className="stack bi-enter">
      <section className={`card card-p bi-result ${kind}`}>
        <span className="bi-mark" aria-hidden>{ICON[kind]}</span>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h3>{kind === 'completed' ? 'Import complete' : kind === 'failed' ? 'Nothing could be imported' : 'Import partly complete'}</h3>
          <p className="muted small mt-1">Batch ID <b>{batch.reference}</b> · {batch.fileName}</p>
        </div>
      </section>

      <div className="bi-cards">
        <div className="card bi-card ok"><b>{t.imported}</b><span>Successfully imported</span></div>
        <div className={`card bi-card ${t.duplicate ? 'warn' : ''}`}><b>{t.duplicate}</b><span>Skipped duplicates</span></div>
        <div className={`card bi-card ${t.failed + t.invalid ? 'bad' : ''}`}><b>{t.failed + t.invalid}</b><span>Failed or invalid</span></div>
        <div className="card bi-card"><b>{t.rows}</b><span>Rows uploaded</span></div>
      </div>

      {t.imported > 0 && <Notice type="ok">{t.imported} listing{t.imported === 1 ? ' is' : 's are'} now <b>Pending verification</b> and not yet public. Track them in <Link to="/dashboard/bank-auctions?status=pending" className="strong" style={{ textDecoration: 'underline' }}>your listings</Link>.</Notice>}
      {t.failed > 0 && <Notice type="err">{t.failed} row{t.failed === 1 ? '' : 's'} could not be saved. Nothing was duplicated: retrying only tries these again.</Notice>}

      {t.imported > 0 && <PhotosStep batch={batch} />}

      {failed.length > 0 && (
        <section className="card">
          <div className="card-p"><h4>Rows that were not imported</h4></div>
          <div className="table-wrap">
            <table className="tbl bi-tbl">
              <thead><tr><th>Row</th><th>Notice no.</th><th>Status</th><th>Reason</th></tr></thead>
              <tbody>
                {failed.map((r) => (
                  <tr key={r.row}>
                    <td className="strong">{r.row}</td><td className="small">{r.values.notice_number || '—'}</td>
                    <td><span className={`badge ${(ROW_STATUS[r.status] || [])[1]}`}>{(ROW_STATUS[r.status] || [r.status])[0]}</span></td>
                    <td className="small">{r.details || r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="row wrap" style={{ gap: 8 }}>
        {(t.failed > 0 || t.invalid > 0) && <button type="button" className="btn btn-outline" onClick={() => get('failed')}>Download failed rows</button>}
        {t.duplicate > 0 && <button type="button" className="btn btn-outline" onClick={() => get('duplicates')}>Download duplicate report</button>}
        {skipped + t.failed > 0 && <button type="button" className="btn btn-ghost" onClick={() => get('all')}>Full report</button>}
        {batch.canRetry && <button type="button" className="btn btn-primary" disabled={retrying} onClick={onRetry}>{retrying ? 'Retrying…' : `Retry ${t.failed || 'failed'} failed row${t.failed === 1 ? '' : 's'}`}</button>}
      </div>
    </div>
  );
}
