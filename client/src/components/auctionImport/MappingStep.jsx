import { useEffect, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Notice } from '../ui.jsx';
import { ArrowRight, CheckCircle } from '../Icons.jsx';

/** Matches the file's columns to ours. Names that match are already chosen; the rest can be picked by hand. */
export default function MappingStep({ batch, onMapped, onDiscard }) {
  const [guide, setGuide] = useState([]);
  const [map, setMap] = useState(batch.mapping || {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/bank-auction-imports/guide').then((r) => setGuide(r.data.data.fields)).catch(() => {}); }, []);

  const missing = guide.filter((f) => f.required && (map[f.key] === undefined || map[f.key] === null));
  const taken = new Set(Object.values(map).filter((v) => v !== null && v !== undefined));
  const matched = guide.filter((f) => map[f.key] !== undefined && map[f.key] !== null).length;

  const set = (key, value) => setMap((m) => {
    const next = { ...m };
    if (value === '') delete next[key]; else next[key] = Number(value);
    return next;
  });

  async function save() {
    setBusy(true); setError('');
    try { onMapped((await api.put(`/bank-auction-imports/${batch.id}/mapping`, { mapping: map })).data.data); }
    catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <div className="stack bi-enter">
      <section className="card card-p">
        <div className="row-between wrap" style={{ gap: 10 }}>
          <div>
            <h3>3. Match your columns</h3>
            <p className="muted small mt-1"><b>{batch.fileName}</b> has {batch.headers.length} columns and {batch.totals.rows} rows. We matched {matched} of our {guide.length} columns by name.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onDiscard}>Discard this upload</button>
        </div>
        {missing.length > 0
          ? <div className="mt-2"><Notice type="err">Still to match before you can continue: <b>{missing.map((f) => f.header).join(', ')}</b></Notice></div>
          : <div className="mt-2"><Notice type="ok"><CheckCircle style={{ width: 15, height: 15, verticalAlign: '-3px' }} /> Every required column is matched.</Notice></div>}
        {error && <div className="mt-2"><Notice type="err">{error}</Notice></div>}
      </section>

      <section className="card">
        <div className="table-wrap">
          <table className="tbl bi-tbl">
            <thead><tr><th>Our column</th><th>Column in your file</th></tr></thead>
            <tbody>
              {guide.map((f) => {
                const value = map[f.key] ?? '';
                const lacking = f.required && value === '';
                return (
                  <tr key={f.key} className={lacking ? 'bad' : ''}>
                    <td><span className="strong">{f.header}</span> {f.required && <span className="badge badge-red" style={{ marginLeft: 6 }}>Required</span>}<div className="tiny muted">{f.help}</div></td>
                    <td>
                      <select className="select" value={value} onChange={(e) => set(f.key, e.target.value)} aria-label={`Column for ${f.header}`}>
                        <option value="">{f.required ? 'Choose a column…' : 'Not in my file'}</option>
                        {batch.headers.map((h, i) => (
                          <option key={i} value={i} disabled={taken.has(i) && value !== i}>{h || `Column ${i + 1} (no heading)`}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="row-between">
        <button type="button" className="btn btn-outline" onClick={onDiscard}>Start over</button>
        <button type="button" className="btn btn-primary" disabled={busy || missing.length > 0} onClick={save}>{busy ? 'Checking rows…' : <>Check my rows <ArrowRight /></>}</button>
      </div>
    </div>
  );
}
