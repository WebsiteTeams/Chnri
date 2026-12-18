import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Empty, Modal, Notice, Pagination } from '../ui.jsx';
import { Edit, Document, ArrowRight } from '../Icons.jsx';
import { download } from '../../utils/bulkImport.js';
import { FILTERS, ROW_STATUS, rupees, SHEET_FILE } from '../../utils/auctionImport.js';
import ZipSummary, { RecordFiles } from '../import/ZipSummary.jsx';
import TwoUploads from '../import/TwoUploads.jsx';

const Badge = ({ status }) => { const [label, cls] = ROW_STATUS[status] || [status, 'badge-outline']; return <span className={`badge ${cls}`}>{label}</span>; };

/** The checked rows, filterable, with a way to correct any row before importing. */
export default function PreviewStep({ batch, onTotals, onContinue, onChangeColumns, onReplaced }) {
  const toast = useToast();
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const t = batch.totals;

  const load = useCallback(() => api.get(`/bank-auction-imports/${batch.id}/rows`, { params: { filter, page, limit: 25 } })
    .then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errMsg(e))), [batch.id, filter, page]);
  useEffect(() => { load(); }, [load, batch.zip, batch.totals]);

  const get = (type) => download(api, `/bank-auction-imports/${batch.id}/report?type=${type}&format=xlsx`, `${batch.reference}-${type}.xlsx`).catch(() => toast.error('The report could not be downloaded'));
  const cards = [['all', t.rows, 'Total rows', ''], ['valid', t.valid, 'Valid', 'ok'], ['invalid', t.invalid, 'Invalid', 'bad'], ['duplicate', t.duplicate, 'Duplicates', 'warn']];

  return (
    <div className="stack bi-enter">
      <section className="card card-p">
        <div className="row-between wrap" style={{ gap: 10 }}>
          <div>
            <h3>4. Review your rows</h3>
            <p className="muted small mt-1">Fix any invalid row here, or leave it out. Duplicates are never imported and never overwrite an existing listing.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onChangeColumns}>Change column matching</button>
        </div>
        <div className="bi-cards mt-2">
          {cards.map(([key, n, label, cls]) => (
            <button key={key} type="button" className={`card bi-card pick ${cls} ${filter === key ? 'on' : ''}`} aria-pressed={filter === key} onClick={() => { setFilter(key); setPage(1); }}>
              <b>{n}</b><span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      <ZipSummary zip={batch.zip} name={batch.zipName} size={batch.zipSize} />
      {batch.refProblems?.length > 0 && (
        <section className="card card-p">
          <h4>Media and Documents lines that belong to no row</h4>
          <ul className="bi-issues mt-2">{batch.refProblems.map((p, i) => <li key={i} className="error"><b>{p.sheet} · row {p.row}</b> {p.file}: {p.message}</li>)}</ul>
        </section>
      )}
      <details className="card card-p" data-replace>
        <summary className="strong small">Replace the Excel/CSV or ZIP file and check again</summary>
        <p className="tiny muted mt-1">Choose only what you changed; the other file is kept. A new Excel/CSV file replaces any corrections made here.</p>
        <div className="mt-2">
          <TwoUploads sheet={SHEET_FILE} url={`/bank-auction-imports/${batch.id}/sources`} method="put" replace submitLabel="Check again" onDone={onReplaced} />
        </div>
      </details>

      {error && <Notice type="err">{error}</Notice>}
      {!data ? <div className="skel" style={{ height: 220 }} /> : data.data.length === 0 ? (
        <Empty icon={Document} title="No rows here">{filter === 'all' ? 'The file has no rows.' : 'No rows match this filter.'}</Empty>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table className="tbl bi-tbl">
              <thead><tr><th>Row</th><th>Bank</th><th>Notice no.</th><th>Property</th><th>Location</th><th>Reserve</th><th>EMD</th><th>Auction</th><th>Status</th><th>Details</th><th /></tr></thead>
              <tbody>
                {data.data.map((r) => (
                  <tr key={r.row} className={r.status === 'invalid' ? 'bad' : ''}>
                    <td className="strong">{r.row}</td>
                    <td className="small">{r.values.bank_name || '—'}</td>
                    <td className="small nowrap">{r.values.notice_number || '—'}</td>
                    <td className="small" style={{ minWidth: 160 }}>{r.values.title || '—'}</td>
                    <td className="small">{[r.values.city, r.values.state].filter(Boolean).join(', ') || '—'}</td>
                    <td className="small nowrap">{rupees(r.values.reserve_price)}</td>
                    <td className="small nowrap">{rupees(r.values.emd_amount)}</td>
                    <td className="small nowrap">{[r.values.auction_date, r.values.auction_time].filter(Boolean).join(' ') || '—'}</td>
                    <td><Badge status={r.status} /></td>
                    <td className="small" style={{ minWidth: 220 }}>
                      {r.errors.length > 0 ? <ul className="bi-issues" style={{ maxHeight: 120 }}>{r.errors.map((e, i) => <li key={i} className="error">{e.message}</li>)}</ul> : (r.details || <span className="muted">Ready to import</span>)}
                      {r.files?.length > 0 && <details><summary className="tiny">{r.files.length} file(s)</summary><RecordFiles files={r.files} /></details>}
                    </td>
                    <td><button type="button" className="btn btn-xs btn-outline" onClick={() => setEditing(r)} aria-label={`Edit row ${r.row}`}><Edit /> {r.status === 'valid' ? 'Edit' : 'Fix'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-p"><Pagination page={data.page} pages={data.pages} onChange={setPage} /></div>
        </section>
      )}

      <div className="card card-p bi-actions">
        <div className="row wrap" style={{ gap: 8, flex: 1 }}>
          {t.invalid > 0 && <button type="button" className="btn btn-outline btn-sm" onClick={() => get('failed')}>Download invalid rows</button>}
          {t.duplicate > 0 && <button type="button" className="btn btn-outline btn-sm" onClick={() => get('duplicates')}>Download duplicate report</button>}
        </div>
        <button type="button" className="btn btn-primary" disabled={!t.valid} onClick={onContinue}>{t.valid ? <>Continue with {t.valid} valid row{t.valid === 1 ? '' : 's'} <ArrowRight /></> : 'No valid rows to import'}</button>
      </div>

      {editing && <RowEditor batch={batch} row={editing} onClose={() => setEditing(null)} onSaved={(totals, close) => { if (close) setEditing(null); onTotals(totals); load(); }} />}
    </div>
  );
}

function RowEditor({ batch, row, onClose, onSaved }) {
  const [guide, setGuide] = useState([]);
  const [values, setValues] = useState(row.values);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/bank-auction-imports/guide').then((r) => setGuide(r.data.data.fields)).catch(() => {}); }, []);
  const mapped = Object.keys(batch.mapping || {});
  const shown = guide.filter((f) => f.required || mapped.includes(f.key) || values[f.key]);
  const current = saved || row;
  const problem = (key) => current.errors.find((e) => e.field === key)?.message;

  async function save() {
    setBusy(true); setError('');
    try {
      const { data } = await api.put(`/bank-auction-imports/${batch.id}/rows/${row.row}`, { values });
      const fixed = data.data.row.status === 'valid';
      onSaved(data.data.totals, fixed);
      if (!fixed) { // stay open while something is still wrong, so the person sees what
        setSaved(data.data.row);
        setError(data.data.row.status === 'duplicate' ? data.data.row.details : '');
      }
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <Modal title={`Row ${row.row}`} onClose={onClose}
           footer={<><button className="btn btn-outline" onClick={onClose}>Close</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Checking…' : 'Save and re-check'}</button></>}>
      {current.errors.length > 0 && <div className="mb-2"><Notice type="err">{current.errors.length} thing{current.errors.length === 1 ? '' : 's'} to fix in this row.</Notice></div>}
      {error && <div className="mb-2"><Notice type="info">{error}</Notice></div>}
      <div className="stack" style={{ gap: 12, maxHeight: '60vh', overflowY: 'auto', paddingRight: 4 }}>
        {shown.map((f) => (
          <label key={f.key} className="field">
            <span>{f.header}{f.required ? ' *' : ''}</span>
            {f.key === 'description' || f.key === 'notes' || f.key === 'address'
              ? <textarea className="input" rows={3} value={values[f.key] || ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
              : <input className="input" value={values[f.key] || ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} placeholder={f.example || ''} />}
            {problem(f.key) && <small className="err-text">{problem(f.key)}</small>}
          </label>
        ))}
      </div>
    </Modal>
  );
}
