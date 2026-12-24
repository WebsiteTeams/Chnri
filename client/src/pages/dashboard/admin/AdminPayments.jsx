import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { paiseLabel } from '../../../utils/investment.js';

const KIND = { investment: 'Investment', return: 'Return', repayment: 'Capital back' };
const STATUS = { recorded: ['Awaiting verification', 'badge-gold'], verified: ['Verified', 'badge-green'], rejected: ['Rejected', 'badge-red'], void: ['Withdrawn', 'badge-outline'] };

/** Payment records across agreements. RNI settles a dispute here; it never receives or pays out money. */
export default function AdminPayments() {
  const [status, setStatus] = useState('recorded');
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => { setFailed(false); api.get('/admin/investments/transactions', { params: { status } }).then((r) => setD(r.data)).catch(() => setFailed(true)); }, [status]);
  useEffect(load, [load]);
  const decide = async (t, decision) => {
    const note = window.prompt(decision === 'verify' ? 'Why is RNI verifying this payment? (recorded in the audit log, both parties are told)' : 'Why is RNI rejecting this payment?');
    if (!note || note.trim().length < 3) return;
    try { await api.post(`/admin/investments/transactions/${t.id}/decision`, { decision, note: note.trim() }); setMsg(['ok', 'Recorded.']); load(); } catch (e) { setMsg(['err', errMsg(e)]); }
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <select className="input" style={{ maxWidth: 220 }} value={status} onChange={(e) => { setD(null); setStatus(e.target.value); }}>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}
        </select>
        <span className="tiny muted">Parties normally verify each other. Step in only to settle a dispute or a stuck payment.</span>
      </div>
      {msg && <Notice type={msg[0]}>{msg[1]}</Notice>}
      {failed ? <LoadError message="Could not load payments." onRetry={load} /> : !d ? <PageLoader label="Loading…" /> : d.data.length === 0 ? <Empty title="Nothing here">No payments with this status.</Empty> : (
        <div className="card table-wrap"><table className="tbl">
          <thead><tr><th>Payment</th><th>Agreement</th><th>Amount</th><th>Recorded by</th><th>Status</th><th /></tr></thead>
          <tbody>{d.data.map((t) => (
            <tr key={t.id}><td className="small">{KIND[t.kind]}<div className="tiny muted">{t.txnId} · {new Date(t.paidOn).toLocaleDateString('en-IN')}{t.reference ? ` · ${t.reference}` : ''}</div></td>
              <td className="small">{t.agreementNo}</td><td className="small">{paiseLabel(t.amountPaise)}</td><td className="small">{t.recordedByRole}</td>
              <td><span className={`badge ${STATUS[t.status][1]}`}>{STATUS[t.status][0]}</span>{t.decisionNote && <div className="tiny muted">{t.decisionNote}</div>}</td>
              <td>{t.status === 'recorded' && <div className="row" style={{ gap: 6 }}><button className="btn btn-xs btn-primary" onClick={() => decide(t, 'verify')}>Verify</button><button className="btn btn-xs btn-danger" onClick={() => decide(t, 'reject')}>Reject</button></div>}</td></tr>))}</tbody>
        </table></div>
      )}
    </div>
  );
}
