import { useEffect, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Field, Notice } from '../ui.jsx';

const CATEGORY = { misleading_listing: 'Misleading listing', payment_issue: 'Payment issue', provider_conduct: 'Provider conduct', investor_conduct: 'Investor conduct', document_concern: 'Document concern', other: 'Something else' };
const STATUS = { open: ['Open', 'badge-gold'], in_review: ['In review', 'badge-navy'], resolved: ['Resolved', 'badge-green'], dismissed: ['Closed', 'badge-outline'] };

/** Files a complaint about a listing (opportunityId) or an agreement (agreementId). RNI reviews it; the other party is not told. */
export function ReportBox({ opportunityId, agreementId }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ category: 'misleading_listing', details: '' });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const send = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { const r = await api.post('/investments/complaints', { ...f, ...(agreementId ? { agreementId } : { opportunityId }) }); setMsg(['ok', r.data.message]); setOpen(false); setF({ ...f, details: '' }); } catch (err) { setMsg(['err', errMsg(err)]); } finally { setBusy(false); }
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      {msg && <Notice type={msg[0]}>{msg[1]}</Notice>}
      {!open ? <button className="btn btn-xs btn-outline" onClick={() => setOpen(true)}>Report a problem</button> : (
        <form className="card card-p stack" style={{ gap: 8 }} onSubmit={send}>
          <Field label="What is it about"><select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="What happened" required hint="Be specific: dates, amounts, who said what. RNI reviews it; the other party is not told you reported them."><textarea className="input" rows={4} minLength={20} maxLength={2000} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></Field>
          <div className="row" style={{ gap: 8 }}><button className="btn btn-primary btn-sm" disabled={busy || f.details.trim().length < 20}>Send to RNI</button><button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(false)}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}

export function MyComplaints() {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get('/investments/complaints/mine').then((r) => setRows(r.data.data)).catch(() => setRows([])); }, []);
  if (!rows?.length) return null;
  return (
    <section className="stack" style={{ gap: 8 }}>
      <h3 style={{ margin: 0 }}>My complaints</h3>
      {rows.map((c) => (
        <div key={c.id} className="card card-p stack" style={{ gap: 4 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><b className="small">{c.complaintNo} · {CATEGORY[c.category]}</b><span className={`badge ${STATUS[c.status][1]}`}>{STATUS[c.status][0]}</span></div>
          <div className="tiny muted">{c.opportunity?.title || c.agreementNo} · {new Date(c.createdAt).toLocaleDateString('en-IN')}</div>
          {c.response && <div className="small"><b>RNI:</b> {c.response}</div>}
        </div>))}
    </section>
  );
}
export { CATEGORY, STATUS };
