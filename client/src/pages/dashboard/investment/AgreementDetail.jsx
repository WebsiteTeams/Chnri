// One agreement, for either party. Providers edit the draft and submit it;
// both parties see the terms, versions, files and signing steps.
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { apiBase, errMsg, TOKEN_KEY } from '../../../api/client.js';
import { Field, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { ReportBox } from '../../../components/investment/Complaints.jsx';
import Tabs from '../../../components/investment/Tabs.jsx';
import LedgerPanel from '../../../components/investment/LedgerPanel.jsx';
import ProjectUpdates from '../../../components/investment/ProjectUpdates.jsx';
import AgreementCalculator from '../../../components/investment/AgreementCalculator.jsx';
import { AGREEMENT_STATUS, FREQUENCY_LABEL, MODEL_LABEL, PERIOD_LABEL, SCHEDULE_KIND, paiseLabel, paiseToRupeesText, rupeesToPaise } from '../../../utils/investment.js';

const stamp = (d) => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const KIND_LABEL = { agreement_draft: 'Draft agreement', agreement_signed: 'Signed agreement', agreement_other: 'Other file' };

function fromServer(a) {
  const t = a.terms.details || {};
  return {
    amount: paiseToRupeesText(a.terms.amountPaise), startDate: a.terms.startDate || '', maturityDate: a.terms.maturityDate || '', durationMonths: a.terms.durationMonths ?? '',
    model: t.model || 'net_profit_sharing', sharePercent: t.sharePercent || '', ratePercent: t.ratePercent || '', period: t.period || 'annual', returnFrequency: t.returnFrequency || 'on_completion',
    revenueDefinition: t.revenueDefinition || '', costDefinition: t.costDefinition || '', repaymentConditions: t.repaymentConditions || '', exitConditions: t.exitConditions || '',
    schedule: a.terms.schedule.map((s) => ({ ...s, amount: paiseToRupeesText(s.amountPaise) })), changeNote: '',
  };
}

function toBody(f) {
  const amountPaise = rupeesToPaise(f.amount);
  if (!amountPaise) return { error: 'Enter the agreed amount as a number' };
  const terms = { model: f.model, returnFrequency: f.returnFrequency };
  for (const k of ['repaymentConditions', 'exitConditions']) if (f[k].trim()) terms[k] = f[k].trim();
  if (f.model !== 'fixed_return') { if (f.sharePercent) terms.sharePercent = f.sharePercent; if (f.revenueDefinition.trim()) terms.revenueDefinition = f.revenueDefinition.trim(); }
  if (f.model === 'net_profit_sharing' && f.costDefinition.trim()) terms.costDefinition = f.costDefinition.trim();
  if (f.model === 'fixed_return') { if (f.ratePercent) terms.ratePercent = f.ratePercent; terms.period = f.period; }
  const schedule = [];
  for (const s of f.schedule) {
    const p = rupeesToPaise(s.amount);
    if (!p || !s.dueDate || !s.label.trim()) return { error: 'Each scheduled payment needs a label, a date and an amount' };
    schedule.push({ label: s.label.trim(), kind: s.kind, dueDate: s.dueDate, amountPaise: p });
  }
  const body = { amountPaise, terms, schedule };
  if (f.startDate) body.startDate = f.startDate;
  if (f.maturityDate) body.maturityDate = f.maturityDate;
  if (String(f.durationMonths).trim()) body.durationMonths = Number(f.durationMonths);
  if (f.changeNote.trim()) body.changeNote = f.changeNote.trim();
  return { body };
}

export default function AgreementDetail({ side }) {
  const { id } = useParams();
  const prov = side === 'provider';
  const door = `/investments/agreements/${side}/${id}`;
  const [a, setA] = useState(null);
  const [f, setF] = useState(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState(null);
  const [missing, setMissing] = useState([]);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState('agreement_draft');
  const [tab, setTab] = useState('terms');
  const fileRef = useRef(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setRow = (i, patch) => setF((x) => ({ ...x, schedule: x.schedule.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const apply = (d) => { setA(d); setF(fromServer(d)); };
  useEffect(() => { api.get(door).then((r) => apply(r.data.data)).catch(() => setFailed(true)); }, [door]);

  const run = async (fn, ok) => {
    setBusy(true); setMsg(null); setMissing([]);
    try { const r = await fn(); if (r?.data?.data?.agreementNo) apply(r.data.data); if (ok) setMsg(['ok', ok]); return true; } catch (e) { setMsg(['err', errMsg(e)]); if (e.response?.data?.missing) setMissing(e.response.data.missing); return false; } finally { setBusy(false); }
  };

  if (failed) return <LoadError title="Agreement not found" message="It may not exist, or it belongs to someone else." />;
  if (!a) return <PageLoader label="Loading…" />;
  const [label, cls] = AGREEMENT_STATUS[a.status];
  const editable = prov && a.status === 'draft';
  const awaiting = a.status === 'sent_for_signature';
  const myConfirm = a.confirmations[side];
  const hasSigned = a.documents.some((d) => d.kind === 'agreement_signed');
  const locked = !!(a.confirmations.provider || a.confirmations.investor);
  const back = prov ? '/dashboard/provider/investments/agreements' : '/dashboard/investor/agreements';
  const dis = busy;
  const t = a.terms;
  const canUpload = !locked && (prov ? ['draft', 'sent_for_signature'] : ['sent_for_signature']).includes(a.status);

  const save = () => { const { body, error } = toBody(f); if (error) return setMsg(['err', error]); run(() => api.put(door, body), 'Saved as a new version.'); };
  const submit = async () => {
    const { body, error } = toBody(f); if (error) return setMsg(['err', error]);
    if (await run(() => api.put(door, { ...body, changeNote: body.changeNote || 'Final check before review' }))) run(() => api.post(`${door}/submit`), 'Submitted for RNI review.');
  };
  const upload = (file) => file && run(async () => {
    const fd = new FormData(); fd.append('kind', kind); fd.append('file', file);
    await api.post(`${door}/documents`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    return api.get(door);
  }, 'File added.');
  const view = async (d) => {
    const r = await fetch(`${apiBase}${door}/documents/${d.id}/file`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } });
    if (!r.ok) return window.alert('That file could not be opened.');
    window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener');
  };
  const decline = () => { const reason = window.prompt('Why are you declining? (the other party will see this)'); if (reason?.trim().length >= 3) run(() => api.post(`${door}/decline`, { reason: reason.trim() }), 'Agreement declined.'); };
  const inForce = ['signed', 'active', 'completed'].includes(a.status);
  const on = (t) => !inForce || tab === t;
  const box = (title, children, hint) => <section className="card card-p stack" style={{ gap: 10 }}><div><h3 style={{ margin: 0 }}>{title}</h3>{hint && <p className="muted small">{hint}</p>}</div>{children}</section>;
  const text = (k, lbl, props = {}) => <Field label={lbl}><input className="input" value={f[k]} onChange={set(k)} disabled={dis} {...props} /></Field>;
  const area = (k, lbl) => <Field label={lbl}><textarea className="textarea" rows={2} maxLength={2000} value={f[k]} onChange={set(k)} disabled={dis} /></Field>;
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 };
  const row = (k, v) => (v ? <tr><td className="muted small">{k}</td><td>{v}</td></tr> : null);

  return (
    <div className="stack" style={{ gap: 14, maxWidth: 980 }}>
      <Link to={back} className="small">← All agreements</Link>
      <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2>{a.agreementNo} <span className="muted small">version {a.version}</span></h2>
          <p className="muted small mt-1">{a.opportunity?.title} · {prov ? `Investor: ${a.investor?.name}` : `Provider: ${a.provider?.companyName || a.provider?.name}`}</p>
        </div>
        <span className={`badge ${cls}`}>{label}</span>
      </div>
      <Notice type="info">{a.notice}</Notice>
      {a.reviewNote && a.status === 'draft' && <Notice type="err">RNI sent this back: {a.reviewNote}</Notice>}
      <Notice type={msg?.[0]}>{msg?.[1]}</Notice>
      {missing.length > 0 && <Notice type="err">Still needed: {missing.join(' · ')}</Notice>}

      {inForce && <Tabs value={tab} onChange={setTab} tabs={[['terms', 'Terms'], ['payments', 'Payments & returns'], ['updates', 'Project updates'], ['calc', 'Calculator'], ['files', 'Files'], ['history', 'History & help']]} />}

      {on('terms') && box('Agreed terms', editable ? (<>
        <div style={grid}>{text('amount', 'Agreed investment amount (₹)', { inputMode: 'decimal' })}{text('startDate', 'Start date', { type: 'date' })}{text('maturityDate', 'Maturity date', { type: 'date' })}</div>
        <Field label="Investment model" hint="Only the chosen model's terms are kept."><select className="select" value={f.model} onChange={set('model')} disabled={dis}>{Object.entries(MODEL_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        {f.model !== 'fixed_return' && <div style={grid}>{text('sharePercent', f.model === 'revenue_sharing' ? 'Investor share of revenue (%)' : 'Investor share of net profit (%)', { inputMode: 'decimal' })}</div>}
        {f.model === 'fixed_return' && <div style={grid}>{text('ratePercent', 'Agreed rate (%)', { inputMode: 'decimal' })}<Field label="The rate applies"><select className="select" value={f.period} onChange={set('period')}>{Object.entries(PERIOD_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>{text('durationMonths', 'Duration (months)', { inputMode: 'numeric' })}</div>}
        {f.model !== 'fixed_return' && area('revenueDefinition', 'Which revenue is counted')}
        {f.model === 'net_profit_sharing' && area('costDefinition', 'Which costs are deducted')}
        <Field label="Return frequency"><select className="select" value={f.returnFrequency} onChange={set('returnFrequency')}>{Object.entries(FREQUENCY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        {area('repaymentConditions', 'Repayment terms')}{area('exitConditions', 'Exit conditions')}
        <div className="stack" style={{ gap: 6 }}>
          <b className="small">Payment schedule</b>
          {f.schedule.map((s, i) => (
            <div key={i} className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <input className="input" style={{ flex: '1 1 140px' }} placeholder="Label" aria-label="Label" value={s.label} onChange={(e) => setRow(i, { label: e.target.value })} />
              <select className="select" style={{ flex: '0 1 170px' }} aria-label="Kind" value={s.kind} onChange={(e) => setRow(i, { kind: e.target.value })}>{Object.entries(SCHEDULE_KIND).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <input className="input" type="date" style={{ flex: '0 1 150px' }} aria-label="Due date" value={s.dueDate} onChange={(e) => setRow(i, { dueDate: e.target.value })} />
              <input className="input" style={{ flex: '0 1 140px' }} placeholder="Amount ₹" aria-label="Amount" inputMode="decimal" value={s.amount} onChange={(e) => setRow(i, { amount: e.target.value })} />
              <button type="button" className="btn btn-xs btn-danger" onClick={() => setF((x) => ({ ...x, schedule: x.schedule.filter((_, j) => j !== i) }))}>Remove</button>
            </div>
          ))}
          <div><button type="button" className="btn btn-xs btn-outline" onClick={() => setF((x) => ({ ...x, schedule: [...x.schedule, { label: '', kind: 'investment', dueDate: '', amount: '' }] }))}>Add payment</button></div>
        </div>
        <Field label="What changed? (kept with this version)"><input className="input" maxLength={300} value={f.changeNote} onChange={set('changeNote')} /></Field>
      </>) : (<>
        <table className="tbl"><tbody>
          {row('Agreed amount', <b>{paiseLabel(t.amountPaise)}</b>)}
          {row('Model', MODEL_LABEL[t.model])}
          {row('Investor share', t.details.sharePercent && `${t.details.sharePercent}% of ${t.model === 'revenue_sharing' ? 'eligible revenue' : 'distributable net profit'}`)}
          {row('Agreed rate', t.details.ratePercent && `${t.details.ratePercent}% ${PERIOD_LABEL[t.details.period]}${t.durationMonths ? `, ${t.durationMonths} months` : ''}`)}
          {row('Starts → matures', `${t.startDate} → ${t.maturityDate}`)}
          {row('Return frequency', FREQUENCY_LABEL[t.details.returnFrequency])}
          {row('Revenue counted', t.details.revenueDefinition)}
          {row('Costs deducted', t.details.costDefinition)}
          {row('Repayment terms', t.details.repaymentConditions)}
          {row('Exit conditions', t.details.exitConditions)}
        </tbody></table>
        {t.schedule.length > 0 && <table className="tbl"><thead><tr><th>Payment</th><th>Kind</th><th>Due</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead><tbody>{t.schedule.map((s, i) => <tr key={i}><td className="small">{s.label}</td><td className="small">{SCHEDULE_KIND[s.kind]}</td><td className="small">{s.dueDate}</td><td className="small" style={{ textAlign: 'right' }}>{paiseLabel(s.amountPaise)}</td></tr>)}</tbody></table>}
        {a.projection && <p className="small">Contractual estimate on these terms: return {paiseLabel(a.projection.returnPaise)}, total payable {paiseLabel(a.projection.totalPayablePaise)}. This is what the agreement would provide, not a record of what is due or paid, and not a guarantee by RNI.</p>}
      </>), editable ? 'Each save makes a new version. Terms are locked once submitted.' : undefined)}

      {on('files') && box('Files', <>
        {a.documents.length === 0 ? <p className="muted small">No files yet.</p> : (
          <table className="tbl"><tbody>{a.documents.map((d) => (
            <tr key={d.id}>
              <td className="small">{KIND_LABEL[d.kind]}</td><td className="small">{d.originalName}</td><td className="small muted">{stamp(d.uploadedAt)}</td>
              <td className="small">{d.status === 'verified' ? 'Seen by RNI' : d.status === 'rejected' ? `Rejected${d.reviewNote ? `: ${d.reviewNote}` : ''}` : 'Uploaded'}</td>
              <td><div className="row" style={{ gap: 6 }}>
                <button className="btn btn-xs btn-outline" onClick={() => view(d)}>View</button>
                {!locked && ['draft', 'sent_for_signature'].includes(a.status) && <button className="btn btn-xs btn-danger" onClick={() => window.confirm('Remove this file?') && run(async () => { await api.delete(`${door}/documents/${d.id}`); return api.get(door); })}>Remove</button>}
              </div></td>
            </tr>
          ))}</tbody></table>
        )}
        <p className="tiny muted">Files are stored encrypted. “Seen by RNI” means a reviewer looked at the file. It is not a legal verification of the agreement or its signatures.</p>
        {canUpload && (
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <select className="select" style={{ maxWidth: 200 }} aria-label="File type" value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(KIND_LABEL).filter(([k]) => k !== 'agreement_signed' || awaiting).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
          </div>
        )}
      </>)}

      {awaiting && box('Signing', <>
        <p className="small">Both parties sign outside RNI. Upload the signed copy, then each party confirms below that they have signed it. The agreement becomes “signed” when both have confirmed.</p>
        <p className="small">Provider: {a.confirmations.provider ? `confirmed ${stamp(a.confirmations.provider)}` : 'not yet'} · Investor: {a.confirmations.investor ? `confirmed ${stamp(a.confirmations.investor)}` : 'not yet'}</p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {!myConfirm && <button className="btn btn-primary btn-sm" disabled={busy || !hasSigned} title={hasSigned ? '' : 'Upload the signed copy first'} onClick={() => window.confirm('Confirm that you have signed this agreement?') && run(() => api.post(`${door}/confirm-signed`), 'Confirmed.')}>I have signed</button>}
          {!locked && <button className="btn btn-danger btn-sm" disabled={busy} onClick={decline}>Decline</button>}
        </div>
      </>)}

      {editable && <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}><button className="btn btn-outline" onClick={save} disabled={busy}>Save</button><button className="btn btn-primary" onClick={submit} disabled={busy}>Submit for RNI review</button></div>}
      {prov && a.status === 'pending_review' && <div><button className="btn btn-outline" disabled={busy} onClick={() => run(() => api.post(`${door}/withdraw`), 'Withdrawn to draft.')}>Withdraw from review</button></div>}

      {inForce && tab === 'payments' && box('Payments and returns', <LedgerPanel door={door} side={side} agreement={a} onChanged={() => api.get(door).then((r) => setA(r.data.data)).catch(() => {})} />)}
      {inForce && tab === 'updates' && a.opportunity && box('Project updates', <ProjectUpdates opportunityId={a.opportunity.id} />)}

      {on('calc') && (a.status !== 'draft' || !prov) && box('What would this come to?', <AgreementCalculator agreement={a} side={side} />, 'Uses this agreement’s own terms. The server does the arithmetic.')}

      {inForce && on('history') && box('Something wrong?', <ReportBox agreementId={a.id} />, 'Report a payment or conduct problem to RNI. The other party is not told.')}
      {on('history') && box('Version history', <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{[...a.versions].reverse().map((v) => <li key={v.version}>Version {v.version} · {stamp(v.at)}{v.reason ? ` · ${v.reason}` : ''} · {paiseLabel(v.snapshot?.amountPaise)}{v.snapshot?.terms?.sharePercent ? ` · ${v.snapshot.terms.sharePercent}%` : v.snapshot?.terms?.ratePercent ? ` · ${v.snapshot.terms.ratePercent}%` : ''}</li>)}</ul>)}
      {on('history') && box('Status history', <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{a.history.map((h, i) => <li key={i}>{h.from ? `${AGREEMENT_STATUS[h.from][0]} → ` : ''}<b>{AGREEMENT_STATUS[h.to][0]}</b> · {h.by} · {stamp(h.at)}{h.note ? ` · ${h.note}` : ''}</li>)}</ul>)}
    </div>
  );
}
