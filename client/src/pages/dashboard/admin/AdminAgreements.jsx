// Admin: review agreement records (inside Investments).
import { useEffect, useState } from 'react';
import api, { apiBase, errMsg, TOKEN_KEY } from '../../../api/client.js';
import { Empty, LoadError, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import { AGREEMENT_STATUS, MODEL_LABEL, paiseLabel } from '../../../utils/investment.js';

const ACTIONS = {
  pending_review: [['approve', 'Send for signature'], ['return', 'Return to draft', true], ['terminate', 'Terminate', true]],
  draft: [['terminate', 'Terminate', true]], sent_for_signature: [['terminate', 'Terminate', true]],
  signed: [['terminate', 'Terminate', true]], active: [['terminate', 'Terminate', true]],
};

const openFile = async (path) => {
  const r = await fetch(`${apiBase}${path}`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } });
  if (!r.ok) return window.alert('That file could not be opened.');
  window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener');
};

function Review({ id, onChanged }) {
  const [a, setA] = useState(null);
  const [msg, setMsg] = useState('');
  const load = () => api.get(`/admin/investments/agreements/${id}`).then((r) => setA(r.data.data)).catch(() => setMsg('Could not load the agreement.'));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!a) return <PageLoader label="Loading…" />;
  const t = a.terms; const d = t.details || {};
  const decide = async (decision, needsReason) => {
    let reason;
    if (needsReason) { reason = window.prompt('Reason (shown to the parties):'); if (!reason?.trim()) return; }
    setMsg('');
    try { await api.post(`/admin/investments/agreements/${id}/decision`, { decision, reason: reason?.trim() }); await load(); onChanged(); } catch (e) { setMsg(errMsg(e)); }
  };
  const kv = (k, v) => (v ? <div className="small" style={{ padding: '3px 0' }}><span className="muted">{k}: </span>{v}</div> : null);
  return (
    <div className="card card-p stack" style={{ gap: 12, background: 'var(--bg-soft, #fafafc)' }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>{a.agreementNo} <span className="muted small">v{a.version}</span></h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {(ACTIONS[a.status] || []).map(([k, l, r]) => <button key={k} className={`btn btn-xs ${k === 'approve' ? 'btn-primary' : k === 'return' ? 'btn-outline' : 'btn-danger'}`} onClick={() => decide(k, r)}>{l}</button>)}
        </div>
      </div>
      <Notice type="err">{msg}</Notice>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
        <div>{kv('Opportunity', a.opportunity?.title)}{kv('Provider', a.provider?.name)}{kv('Investor', a.investor?.name)}{kv('Enquiry', a.enquiryId)}{kv('Amount', paiseLabel(t.amountPaise))}{kv('Period', `${t.startDate} → ${t.maturityDate}`)}</div>
        <div>{kv('Model', MODEL_LABEL[t.model])}{kv('Share', d.sharePercent && `${d.sharePercent}%`)}{kv('Rate', d.ratePercent && `${d.ratePercent}%`)}{kv('Revenue counted', d.revenueDefinition)}{kv('Costs deducted', d.costDefinition)}{kv('Repayment', d.repaymentConditions)}{kv('Exit', d.exitConditions)}</div>
      </div>
      {t.schedule.length > 0 && <div className="small"><b>Schedule:</b> {t.schedule.map((s) => `${s.label} ${s.dueDate} ${paiseLabel(s.amountPaise)}`).join(' · ')}</div>}
      {a.projection && <p className="small">Contractual estimate: return {paiseLabel(a.projection.returnPaise)}, total {paiseLabel(a.projection.totalPayablePaise)}.</p>}
      <div>
        <b className="small">Files</b>
        {a.documents.length === 0 ? <p className="muted small">None.</p> : <ul className="small" style={{ paddingLeft: 18 }}>{a.documents.map((x) => <li key={x.id}>{x.kind.replace('agreement_', '')} · {x.originalName} · {x.status} <button className="btn btn-xs btn-outline" onClick={() => openFile(`/admin/investments/documents/${x.id}/file`)}>View</button></li>)}</ul>}
        <p className="muted small">Review checks that the record is complete and consistent. It is not a legal check of the agreement or its signatures.</p>
      </div>
      <div><b className="small">History</b><ul className="small" style={{ paddingLeft: 18 }}>{a.history.map((h, i) => <li key={i}>{h.from || '–'} → {h.to} · {h.by} · {new Date(h.at).toLocaleString('en-IN')}{h.note ? ` · ${h.note}` : ''}</li>)}</ul></div>
    </div>
  );
}

export default function AdminAgreements() {
  const [status, setStatus] = useState('pending_review');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(null);
  const load = () => { setRows(null); setFailed(false); api.get('/admin/investments/agreements', { params: { status, page } }).then((r) => setRows(r.data)).catch(() => setFailed(true)); };
  useEffect(load, [status, page]);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {Object.entries(AGREEMENT_STATUS).map(([k, [l]]) => <button key={k} className={`btn btn-sm ${status === k ? 'btn-primary' : 'btn-outline'}`} onClick={() => { setStatus(k); setPage(1); setOpen(null); }}>{l}</button>)}
      </div>
      {failed ? <LoadError message="Could not load agreements." onRetry={load} /> : rows === null ? <PageLoader label="Loading…" /> : rows.data.length === 0 ? <Empty title="Nothing here" /> : (
        <>
          {rows.data.map((a) => (
            <div key={a.id} className="stack" style={{ gap: 8 }}>
              <div className="card card-p row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div><b>{a.agreementNo}</b> · {a.opportunity?.title}<div className="muted small">{a.provider?.name} ↔ {a.investor?.name} · {paiseLabel(a.terms.amountPaise)} · {MODEL_LABEL[a.terms.model]}</div></div>
                <button className="btn btn-xs btn-outline" onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? 'Close' : 'Review'}</button>
              </div>
              {open === a.id && <Review id={a.id} onChanged={load} />}
            </div>
          ))}
          <Pagination page={rows.page} pages={rows.pages} onChange={setPage} />
        </>
      )}
    </div>
  );
}
