import { useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Notice } from '../ui.jsx';
import { Shield } from '../Icons.jsx';

/** The last look before anything is created: the numbers, the quota and a declaration. */
export default function ConfirmStep({ batch, onStarted, onBack }) {
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const t = batch.totals;
  const q = batch.quota;

  async function start() {
    setBusy(true); setError('');
    try { onStarted((await api.post(`/bank-auction-imports/${batch.id}/confirm`, { confirm: true, declared })).data.data); }
    catch (e) { setError(errMsg(e)); setBusy(false); }
  }

  const cards = [[t.rows, 'Rows uploaded', ''], [t.valid, 'Valid, will import', 'ok'], [t.invalid, 'Invalid, skipped', t.invalid ? 'bad' : ''], [t.duplicate, 'Duplicates, skipped', t.duplicate ? 'warn' : '']];
  return (
    <div className="stack bi-enter">
      <section className="card card-p">
        <h3>5. Confirm the import</h3>
        <p className="muted small mt-1">Only the valid rows are imported. Nothing is skipped silently: invalid and duplicate rows are listed in the result.</p>
        <div className="bi-cards mt-2">{cards.map(([n, label, cls]) => <div key={label} className={`card bi-card ${cls}`}><b>{n}</b><span>{label}</span></div>)}</div>
      </section>

      <section className="card card-p">
        <h4>Your plan</h4>
        <div className="bi-cards mt-2">
          <div className="card bi-card"><b>{q.willUse}</b><span>Listings this import will use</span></div>
          <div className={`card bi-card ${q.enough ? 'ok' : 'bad'}`}><b>{q.remaining}</b><span>Listings left in your plan</span></div>
          <div className="card bi-card"><b>{Math.max(0, q.remaining - q.willUse)}</b><span>Left afterwards</span></div>
        </div>
        {!q.enough && <div className="mt-2"><Notice type="err">{q.eligible ? `This import needs ${q.willUse} listing${q.willUse === 1 ? '' : 's'} but your plan has ${q.remaining} left. Go back and fix fewer rows, or ask the RNI team to add quota.` : q.reason}</Notice></div>}
        <p className="tiny muted mt-1">Only rows that are actually created use a listing from your plan.</p>
      </section>

      <section className="card card-p">
        <h4><Shield style={{ width: 17, height: 17, verticalAlign: '-3px' }} /> What happens next</h4>
        <ul className="bi-notes">
          <li>Each imported listing is saved as <b>Pending verification</b> and is <b>not published</b>.</li>
          <li>The RNI team verifies each one. The reviewer may ask you to add the auction notice documents and photos before approving.</li>
          <li>Only approved listings appear on the public Bank Auction Properties page.</li>
        </ul>
        <label className="check mt-2" style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} />
          <span className="small">I confirm that I am authorised to submit these auction listings and that the details match the official bank notices.</span>
        </label>
        {error && <div className="mt-2"><Notice type="err">{error}</Notice></div>}
      </section>

      <div className="card card-p bi-actions">
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onBack}>Back to rows</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn-primary" disabled={!declared || busy || !q.enough || !t.valid} onClick={start}>{busy ? 'Starting…' : `Import ${t.valid} valid record${t.valid === 1 ? '' : 's'}`}</button>
      </div>
    </div>
  );
}
