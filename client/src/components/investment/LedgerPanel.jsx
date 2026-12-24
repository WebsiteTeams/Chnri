import { useCallback, useEffect, useState } from 'react';
import api, { apiBase, errMsg, TOKEN_KEY } from '../../api/client.js';
import { Field, LoadError, Notice, PageLoader } from '../ui.jsx';
import { Stat, StatGrid } from './Stat.jsx';
import { paiseLabel, rupeesToPaise } from '../../utils/investment.js';

const MODES = { bank_transfer: 'Bank transfer', upi: 'UPI', cheque: 'Cheque', cash: 'Cash', other: 'Other' };
const TX_STATUS = { recorded: ['Awaiting verification', 'badge-gold'], verified: ['Verified', 'badge-green'], rejected: ['Rejected', 'badge-red'], void: ['Withdrawn', 'badge-outline'] };
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');
const today = () => new Date().toISOString().slice(0, 10);

/** Payments and returns on one agreement. RNI records; the two parties move the money directly. */
export default function LedgerPanel({ door, side, agreement, onChanged }) {
  const prov = side === 'provider';
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState({ amount: '', paidOn: today(), mode: 'bank_transfer', reference: '', note: '', recordId: '', file: null });
  const [rec, setRec] = useState({ kind: 'return', periodKey: '', label: '', dueDate: '', revenue: '', costs: '' });
  const fixed = agreement.terms.model === 'fixed_return';
  const load = useCallback(() => { setFailed(false); api.get(`${door}/ledger`).then((r) => setD(r.data.data)).catch(() => setFailed(true)); }, [door]);
  useEffect(load, [load, agreement.status]);

  const run = async (fn, ok) => {
    setBusy(true); setMsg(null);
    try { const r = await fn(); if (ok) setMsg(['ok', ok]); load(); onChanged?.(); return r; } catch (e) { setMsg(['err', errMsg(e)]); return null; } finally { setBusy(false); }
  };
  if (failed) return <LoadError message="Could not load payments." onRetry={load} />;
  if (!d) return <PageLoader label="Loading payments…" />;
  const s = d.summary;
  const kind = prov ? 'return' : 'investment';
  const records = s.records.filter((r) => !r.settled);

  const submitPay = (e) => {
    e.preventDefault();
    const amountPaise = rupeesToPaise(pay.amount);
    if (!amountPaise) return setMsg(['err', 'Enter the amount in rupees, for example 250000 or 250000.50']);
    if (prov && !pay.recordId) return setMsg(['err', 'Choose which return this payment is for']);
    const fd = new FormData();
    const chosen = s.records.find((r) => r.id === pay.recordId);
    fd.append('kind', prov ? chosen?.kind || 'return' : 'investment'); fd.append('amountPaise', amountPaise); fd.append('paidOn', pay.paidOn); fd.append('mode', pay.mode);
    if (pay.reference.trim()) fd.append('reference', pay.reference.trim());
    if (pay.note.trim()) fd.append('note', pay.note.trim());
    if (prov) fd.append('returnRecordId', pay.recordId);
    if (pay.file) fd.append('file', pay.file);
    run(() => api.post(`${door}/transactions`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }), 'Recorded. The other party will be asked to verify it.').then((r) => r && setPay((p) => ({ ...p, amount: '', reference: '', note: '', file: null })));
  };
  const submitRecord = (e) => {
    e.preventDefault();
    const body = { kind: rec.kind, periodKey: rec.periodKey.trim(), ...(rec.label.trim() ? { label: rec.label.trim() } : {}), ...(rec.dueDate ? { dueDate: rec.dueDate } : {}) };
    if (!fixed) {
      const rev = rupeesToPaise(rec.revenue);
      if (!rev) return setMsg(['err', 'Enter the eligible revenue for the period in rupees']);
      body.eligibleRevenuePaise = rev;
      if (rec.costs.trim()) { const c = rupeesToPaise(rec.costs); if (!c) return setMsg(['err', 'Costs must be an amount in rupees']); body.eligibleCosts = [{ label: 'Eligible costs', amountPaise: c }]; }
    }
    if (!body.periodKey) return setMsg(['err', 'Name the period, for example 2027-Q1']);
    run(() => api.post(`${door}/returns`, body), 'Recorded. The investor can now see what is due.').then((r) => r && setRec((x) => ({ ...x, periodKey: '', label: '', revenue: '', costs: '' })));
  };
  const decide = (t, decision) => {
    const note = decision === 'reject' ? window.prompt('Why are you rejecting this payment? (the other party will see this)') : undefined;
    if (decision === 'reject' && !note?.trim()) return;
    if (decision === 'verify' && !window.confirm('Confirm that this payment has actually reached you?')) return;
    run(() => api.post(`${door}/transactions/${t.id}/decision`, { decision, ...(note ? { note: note.trim() } : {}) }), decision === 'verify' ? 'Payment verified.' : 'Payment rejected.');
  };
  const proof = async (t) => {
    const r = await fetch(`${apiBase}${door}/transactions/${t.id}/proof`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } });
    if (!r.ok) return window.alert('The proof could not be opened.');
    window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener');
  };
  const complete = () => window.confirm('Mark this agreement as completed? This ends the agreement and cannot be undone.') && run(() => api.post(`${door}/complete`).then(() => null), 'Agreement completed.');
  const tbl = (head, rows) => <div className="card table-wrap"><table className="tbl"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows}</tbody></table></div>;

  return (
    <div className="stack" style={{ gap: 14 }}>
      <Notice type="info">{d.notice}</Notice>
      {msg && <Notice type={msg[0]}>{msg[1]}</Notice>}
      <StatGrid>
        <Stat label="Agreed" value={paiseLabel(s.investment.agreedPaise)} />
        <Stat label="Invested (verified)" value={paiseLabel(s.investment.receivedPaise)} hint={s.investment.pendingPaise ? `${paiseLabel(s.investment.pendingPaise)} awaiting verification` : `${paiseLabel(s.investment.remainingPaise)} still to come`} />
        <Stat label="Returns due" value={paiseLabel(s.returns.duePaise)} hint="As recorded by the provider" />
        <Stat label="Returns received (verified)" value={paiseLabel(s.returns.receivedPaise)} hint={s.returns.pendingPaise ? `${paiseLabel(s.returns.pendingPaise)} awaiting verification` : undefined} />
        <Stat label="Outstanding" value={paiseLabel(s.returns.outstandingPaise)} tone={s.returns.overdueCount ? 'warn' : undefined} hint={s.returns.overdueCount ? `${s.returns.overdueCount} overdue` : 'Nothing overdue'} />
      </StatGrid>

      {s.records.length > 0 && (<>
        <h3 style={{ margin: 0 }}>Returns due</h3>
        {tbl(['Period', 'Due date', 'Due', 'Received', 'Outstanding', ''], s.records.map((r) => (
          <tr key={r.id}><td className="small"><b>{r.label || r.periodKey}</b><div className="tiny muted">{r.kind === 'repayment' ? 'Return of capital' : 'Return'}</div></td><td className="small">{day(r.dueDate)}</td><td className="small">{paiseLabel(r.duePaise)}</td>
            <td className="small">{paiseLabel(r.receivedPaise)}{r.pendingPaise ? <div className="tiny muted">+{paiseLabel(r.pendingPaise)} pending</div> : null}</td>
            <td className="small">{paiseLabel(r.outstandingPaise)}</td>
            <td>{r.settled ? <span className="badge badge-green">Settled</span> : r.overdue ? <span className="badge badge-red">Overdue</span> : <span className="badge badge-outline">Due</span>}
              {prov && !r.receivedPaise && !r.pendingPaise && <button className="btn btn-xs btn-outline" style={{ marginLeft: 6 }} disabled={busy} onClick={() => window.confirm('Cancel this record?') && run(() => api.post(`${door}/returns/${r.id}/cancel`).then(() => null), 'Record cancelled.')}>Cancel</button>}</td></tr>)))}
      </>)}

      {d.transactions.length > 0 && (<>
        <h3 style={{ margin: 0 }}>Payment records</h3>
        {tbl(['Date', 'For', 'Amount', 'How', 'Status', ''], d.transactions.map((t) => (
          <tr key={t.id}><td className="small">{day(t.paidOn)}<div className="tiny muted">{t.txnId}</div></td>
            <td className="small">{t.kind === 'investment' ? 'Investment' : t.kind === 'repayment' ? 'Capital back' : 'Return'}<div className="tiny muted">by the {t.recordedByRole}</div></td>
            <td className="small">{paiseLabel(t.amountPaise)}</td>
            <td className="small">{MODES[t.mode]}{t.reference ? <div className="tiny muted">Ref {t.reference}</div> : null}</td>
            <td><span className={`badge ${TX_STATUS[t.status][1]}`}>{TX_STATUS[t.status][0]}</span>{t.decisionNote && <div className="tiny muted">{t.decisionNote}</div>}</td>
            <td><div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {t.hasProof && <button className="btn btn-xs btn-outline" onClick={() => proof(t)}>Proof</button>}
              {t.canVerify && <><button className="btn btn-xs btn-primary" disabled={busy} onClick={() => decide(t, 'verify')}>Verify</button><button className="btn btn-xs btn-danger" disabled={busy} onClick={() => decide(t, 'reject')}>Reject</button></>}
              {t.canVoid && <button className="btn btn-xs btn-outline" disabled={busy} onClick={() => window.confirm('Withdraw this record?') && run(() => api.post(`${door}/transactions/${t.id}/void`).then(() => null), 'Withdrawn.')}>Withdraw</button>}
            </div></td></tr>)))}
      </>)}

      {((!prov && d.canRecordInvestment) || (prov && d.canRecordReturn && records.length > 0)) && (
        <form className="card card-p stack" style={{ gap: 10 }} onSubmit={submitPay}>
          <h3 style={{ margin: 0 }}>{prov ? 'Record a return you have paid' : 'Record an investment payment you have made'}</h3>
          <p className="muted small" style={{ margin: 0 }}>{prov ? 'Pay the investor directly, then record it here. It counts once the investor verifies it.' : 'Pay the provider directly, then record it here. It counts once the provider verifies it.'}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            {prov && <Field label="Which return" required><select className="input" value={pay.recordId} onChange={(e) => setPay({ ...pay, recordId: e.target.value })}><option value="">Choose…</option>{records.map((r) => <option key={r.id} value={r.id}>{r.label || r.periodKey} — {paiseLabel(r.outstandingPaise)} outstanding</option>)}</select></Field>}
            <Field label="Amount (₹)" required><input className="input" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
            <Field label="Date paid" required><input className="input" type="date" max={today()} value={pay.paidOn} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })} /></Field>
            <Field label="How"><select className="input" value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })}>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Bank or UPI reference"><input className="input" maxLength={80} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
            <Field label="Proof (optional)" hint="Receipt or statement, PDF or image"><input className="input" type="file" accept="application/pdf,image/*" onChange={(e) => setPay({ ...pay, file: e.target.files?.[0] || null })} /></Field>
          </div>
          <Field label="Note"><input className="input" maxLength={300} value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
          <div><button className="btn btn-primary" disabled={busy}>Record payment</button></div>
        </form>
      )}

      {prov && d.canRecordReturn && (
        <form className="card card-p stack" style={{ gap: 10 }} onSubmit={submitRecord}>
          <h3 style={{ margin: 0 }}>Record what is due for a period</h3>
          <p className="muted small" style={{ margin: 0 }}>{fixed ? 'The amount comes from the agreed rate and cannot be changed here.' : 'Enter the period’s figures. The amount due is worked out by the server from the agreed terms.'}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            {fixed && <Field label="What"><select className="input" value={rec.kind} onChange={(e) => setRec({ ...rec, kind: e.target.value })}><option value="return">The return</option><option value="repayment">Return of capital</option></select></Field>}
            <Field label="Period" required hint="For example 2027-Q1"><input className="input" maxLength={40} value={rec.periodKey} onChange={(e) => setRec({ ...rec, periodKey: e.target.value })} /></Field>
            <Field label="Label"><input className="input" maxLength={120} value={rec.label} onChange={(e) => setRec({ ...rec, label: e.target.value })} /></Field>
            <Field label="Payable by"><input className="input" type="date" value={rec.dueDate} onChange={(e) => setRec({ ...rec, dueDate: e.target.value })} /></Field>
            {!fixed && <Field label="Eligible revenue (₹)" required><input className="input" inputMode="decimal" value={rec.revenue} onChange={(e) => setRec({ ...rec, revenue: e.target.value })} /></Field>}
            {agreement.terms.model === 'net_profit_sharing' && <Field label="Eligible costs (₹)"><input className="input" inputMode="decimal" value={rec.costs} onChange={(e) => setRec({ ...rec, costs: e.target.value })} /></Field>}
          </div>
          <div><button className="btn btn-outline" disabled={busy}>Calculate and record</button></div>
        </form>
      )}

      {prov && agreement.status === 'active' && <div><button className="btn btn-outline" disabled={busy} onClick={complete}>Mark agreement completed</button><p className="tiny muted mt-1">Available after maturity, once every return is paid and verified.</p></div>}
    </div>
  );
}
