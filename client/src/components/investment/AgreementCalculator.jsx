import { useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Field, Notice } from '../ui.jsx';
import { paiseLabel, rupeesToPaise } from '../../utils/investment.js';

/** One item per line, as "label: amount" or just "amount". Returns [{label, amountPaise}], or null if a line is not an amount. */
function parseItems(text, { signed = false } = {}) {
  const out = [];
  for (const l of text.split('\n').map((x) => x.trim()).filter(Boolean)) {
    const at = l.lastIndexOf(':');
    const [label, raw] = at >= 0 ? [l.slice(0, at).trim(), l.slice(at + 1).trim()] : ['', l];
    const neg = signed && raw.startsWith('-');
    const p = rupeesToPaise(neg ? raw.slice(1) : raw);
    if (!p) return null;
    out.push({ ...(label ? { label } : {}), amountPaise: neg ? -p : p });
  }
  return out;
}

/** A "what would this come to" calculation. The figures come from the server's engine, using the agreement's own terms. */
export default function AgreementCalculator({ agreement, side }) {
  const model = agreement.terms.model;
  const [f, setF] = useState({ revenue: '', deductions: '', costs: '', adjustments: '' });
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const run = async (e) => {
    e.preventDefault(); setErr(''); setRes(null);
    const body = {};
    if (model !== 'fixed_return') {
      const rev = f.revenue.trim() === '0' ? 0 : rupeesToPaise(f.revenue);
      if (rev === null) return setErr('Enter the revenue as a number');
      body.eligibleRevenuePaise = rev;
      const fields = model === 'revenue_sharing' ? [['deductions', 'deductions', false]] : [['costs', 'eligibleCosts', false], ['adjustments', 'adjustments', true]];
      for (const [k, key, signed] of fields) {
        const parsed = parseItems(f[k], { signed });
        if (parsed === null) return setErr(`Each line should be an amount, or "label: amount"`);
        if (parsed.length) body[key] = parsed;
      }
    }
    setBusy(true);
    try { setRes((await api.post(`/investments/agreements/${side}/${agreement.id}/calculate`, body)).data.data); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={run} className="stack" style={{ gap: 10 }}>
      {model === 'fixed_return' ? <p className="small muted">A fixed return follows from the agreed amount, rate and period. There is nothing more to enter.</p> : (<>
        <Field label="Eligible revenue (₹)" hint="As defined in the agreement"><input className="input" inputMode="decimal" value={f.revenue} onChange={set('revenue')} /></Field>
        {model === 'revenue_sharing' && <Field label="Agreed deductions (₹), one per line" hint="Leave empty if the agreement allows none"><textarea className="textarea" rows={2} value={f.deductions} onChange={set('deductions')} /></Field>}
        {model === 'net_profit_sharing' && <>
          <Field label="Eligible costs (₹), one per line" hint='For example "Construction: 30000000"'><textarea className="textarea" rows={3} value={f.costs} onChange={set('costs')} /></Field>
          <Field label="Agreed adjustments (₹), one per line" hint="Use a minus sign for a deduction"><textarea className="textarea" rows={2} value={f.adjustments} onChange={set('adjustments')} /></Field>
        </>}
      </>)}
      <Notice type="err">{err}</Notice>
      <div><button className="btn btn-outline btn-sm" disabled={busy}>{busy ? 'Calculating…' : 'Calculate'}</button></div>
      {res && (
        <div className="card card-p" style={{ background: 'var(--bg-soft, #fafafc)' }}>
          <table className="tbl"><tbody>
            {res.steps.map((s, i) => <tr key={i}><td className="small">{s.label}<div className="tiny muted">{s.formula}</div></td><td className="small" style={{ textAlign: 'right' }}>{paiseLabel(s.amountPaise)}</td></tr>)}
            <tr><td><b>Return on this basis</b></td><td style={{ textAlign: 'right' }}><b>{paiseLabel(res.returnPaise)}</b></td></tr>
            {res.model === 'fixed_return' && <tr><td><b>Total contractually payable</b></td><td style={{ textAlign: 'right' }}><b>{paiseLabel(res.totalPayablePaise)}</b></td></tr>}
          </tbody></table>
          {res.noDistributableProfit && <p className="small err">No distributable profit on these figures, so no profit share is payable.</p>}
          <p className="tiny muted mt-1">{res.notice}</p>
        </div>
      )}
    </form>
  );
}
