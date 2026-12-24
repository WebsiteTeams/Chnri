// Create or edit one investment opportunity: details, photos, documents, and
// the submit / publish / pause / close actions. Amounts are typed in rupees and
// sent as whole paise; every rule is enforced again by the server.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api, { apiBase, errMsg, TOKEN_KEY } from '../../../api/client.js';
import { Field, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { CATEGORY_LABEL, DOC_KIND_LABEL, FREQUENCY_LABEL, MODEL_LABEL, OPP_STATUS, PERIOD_LABEL, PROJECT_STATUS_LABEL, paiseToRupeesText, rupeesToPaise } from '../../../utils/investment.js';
import ProjectUpdates from '../../../components/investment/ProjectUpdates.jsx';

const MONEY = ['totalProjectValuePaise', 'totalInvestmentPaise', 'minInvestmentPaise', 'maxInvestmentPaise'];
const DOC_KINDS = ['ownership', 'land', 'building_approval', 'planning_permission', 'financial', 'valuation', 'agreement', 'other'];
const day = (d) => (d ? String(d).slice(0, 10) : '');

const blank = { projectName: '', title: '', description: '', category: 'apartments', city: '', locality: '', address: '', mapUrl: '', videos: '', projectStatus: 'planning', expectedCompletion: '', providerDetails: '',
  totalProjectValuePaise: '', totalInvestmentPaise: '', minInvestmentPaise: '', maxInvestmentPaise: '', durationMonths: '', startDate: '', closingDate: '', riskDisclosure: '',
  model: 'net_profit_sharing', sharePercent: '', ratePercent: '', period: 'annual', returnFrequency: 'on_completion', revenueDefinition: '', costDefinition: '', repaymentConditions: '', exitConditions: '' };

function fromServer(o) {
  const t = o.terms || {};
  const f = { ...blank };
  for (const k of ['projectName', 'title', 'description', 'category', 'city', 'locality', 'address', 'mapUrl', 'projectStatus', 'providerDetails', 'riskDisclosure']) f[k] = o[k] ?? blank[k];
  for (const k of MONEY) f[k] = paiseToRupeesText(o[k]);
  f.durationMonths = o.durationMonths ?? ''; f.expectedCompletion = day(o.expectedCompletion); f.startDate = day(o.startDate); f.closingDate = day(o.closingDate);
  f.videos = (o.videos || []).map((v) => v.url).join('\n');
  for (const k of ['sharePercent', 'ratePercent', 'period', 'returnFrequency', 'revenueDefinition', 'costDefinition', 'repaymentConditions', 'exitConditions']) f[k] = t[k] ?? blank[k];
  f.model = t.model || blank.model;
  return f;
}

/** The request body from the form. Returns { body } or { error }. Empty fields are left out so a draft can be saved half-written. */
function toBody(f) {
  const body = {};
  for (const k of ['projectName', 'title', 'description', 'city', 'locality', 'address', 'mapUrl', 'providerDetails', 'riskDisclosure']) if (f[k].trim()) body[k] = f[k].trim();
  body.category = f.category; body.projectStatus = f.projectStatus;
  for (const k of MONEY) if (f[k].toString().trim()) { const p = rupeesToPaise(f[k]); if (!p) return { error: 'Amounts must be numbers such as 2500000 or 2500000.50' }; body[k] = p; }
  if (String(f.durationMonths).trim()) { const n = Number(f.durationMonths); if (!Number.isInteger(n) || n < 1 || n > 600) return { error: 'Duration must be a whole number of months' }; body.durationMonths = n; }
  for (const k of ['expectedCompletion', 'startDate', 'closingDate']) if (f[k]) body[k] = f[k];
  body.videos = f.videos.split('\n').map((v) => v.trim()).filter(Boolean);
  const terms = { model: f.model, returnFrequency: f.returnFrequency };
  for (const k of ['repaymentConditions', 'exitConditions']) if (f[k].trim()) terms[k] = f[k].trim();
  if (f.model !== 'fixed_return') { if (f.sharePercent) terms.sharePercent = f.sharePercent; if (f.revenueDefinition.trim()) terms.revenueDefinition = f.revenueDefinition.trim(); }
  if (f.model === 'net_profit_sharing' && f.costDefinition.trim()) terms.costDefinition = f.costDefinition.trim();
  if (f.model === 'fixed_return') { if (f.ratePercent) terms.ratePercent = f.ratePercent; terms.period = f.period; }
  body.terms = terms;
  return { body };
}

export default function OpportunityForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const [o, setO] = useState(null);
  const [f, setF] = useState(blank);
  const [flags, setFlags] = useState({});
  const [state, setState] = useState(id ? 'loading' : 'ready');
  const [msg, setMsg] = useState(null);
  const [missing, setMissing] = useState([]);
  const [busy, setBusy] = useState(false);
  const [docKind, setDocKind] = useState('ownership');
  const [docShare, setDocShare] = useState(false);
  const fileRef = useRef(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const editable = !o || ['draft', 'rejected'].includes(o.status);

  const apply = (data) => { setO(data); setF(fromServer(data)); };
  useEffect(() => { api.get('/investments/settings').then((r) => setFlags(r.data.data.flags)).catch(() => {}); }, []);
  useEffect(() => {
    if (!id) return;
    api.get(`/investments/opportunities/mine/${id}`).then((r) => { apply(r.data.data); setState('ready'); }).catch(() => setState('failed'));
  }, [id]);

  const run = async (fn) => { setBusy(true); setMsg(null); setMissing([]); try { await fn(); } catch (e) { setMsg(['err', errMsg(e)]); if (e.response?.data?.missing) setMissing(e.response.data.missing); } finally { setBusy(false); } };

  const save = () => run(async () => {
    const { body, error } = toBody(f);
    if (error) return setMsg(['err', error]);
    if (!o) { const r = await api.post('/investments/opportunities/mine', body); nav(`/dashboard/provider/investments/${r.data.data.id}`, { replace: true }); return; }
    apply((await api.put(`/investments/opportunities/mine/${o.id}`, body)).data.data); setMsg(['ok', 'Saved.']);
  });
  const act = (action) => run(async () => {
    if (editable && ['submit'].includes(action)) { // save first, so the server checks what is on screen
      const { body, error } = toBody(f); if (error) return setMsg(['err', error]);
      await api.put(`/investments/opportunities/mine/${o.id}`, body);
    }
    apply((await api.post(`/investments/opportunities/mine/${o.id}/action`, { action })).data.data);
    setMsg(['ok', { submit: 'Submitted for RNI review.', publish: 'Published.', pause: 'Paused.', resume: 'Live again.', close: 'Closed.', withdraw: 'Withdrawn to draft.' }[action]]);
  });
  const addImage = (file) => file && run(async () => {
    const fd = new FormData(); fd.append('image', file);
    apply((await api.post(`/investments/opportunities/mine/${o.id}/images`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })).data.data);
  });
  const dropImage = (name) => run(async () => apply((await api.delete(`/investments/opportunities/mine/${o.id}/images/${encodeURIComponent(name)}`)).data.data));
  const addDoc = (file) => file && run(async () => {
    const fd = new FormData(); fd.append('kind', docKind); fd.append('visibility', docShare ? 'investors' : 'private'); fd.append('file', file);
    await api.post(`/investments/opportunities/mine/${o.id}/documents`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    apply((await api.get(`/investments/opportunities/mine/${o.id}`)).data.data); if (fileRef.current) fileRef.current.value = '';
  });
  const dropDoc = (d) => run(async () => { await api.delete(`/investments/opportunities/mine/${o.id}/documents/${d.id}`); apply((await api.get(`/investments/opportunities/mine/${o.id}`)).data.data); });
  const openDoc = async (d) => {
    const r = await fetch(`${apiBase}/investments/opportunities/mine/${o.id}/documents/${d.id}/file`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } });
    if (!r.ok) return window.alert('That document could not be opened.');
    window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener');
  };

  if (state === 'loading') return <PageLoader label="Loading…" />;
  if (state === 'failed') return <LoadError message="Could not load this opportunity." />;
  const dis = !editable || busy;
  const [statusLabel, statusCls] = o ? OPP_STATUS[o.status] : OPP_STATUS.draft;
  const text = (k, label, props = {}) => <Field label={label} required={props.required}><input className="input" value={f[k]} onChange={set(k)} disabled={dis} {...props} /></Field>;
  const area = (k, label, rows = 3, max = 2000) => <Field label={label}><textarea className="textarea" rows={rows} maxLength={max} value={f[k]} onChange={set(k)} disabled={dis} /></Field>;
  const pick = (k, label, opts) => <Field label={label}><select className="select" value={f[k]} onChange={set(k)} disabled={dis}>{Object.entries(opts).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>;
  const card = (title, children, hint) => <section className="card card-p stack" style={{ gap: 12 }}><div><h3 style={{ margin: 0 }}>{title}</h3>{hint && <p className="muted small mt-1">{hint}</p>}</div>{children}</section>;
  const grid2 = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 };

  return (
    <div className="stack" style={{ gap: 18, maxWidth: 900 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h2>{o ? (o.title || o.projectName || 'Opportunity') : 'New investment opportunity'}</h2>
        <span className={`badge ${statusCls}`}>{statusLabel}</span>
      </div>
      {o?.adminHold && <Notice type="err">RNI has paused this opportunity{o.reviewNote ? `: ${o.reviewNote}` : ''}. Contact support to have it restored.</Notice>}
      {o?.status === 'rejected' && <Notice type="err">Not approved{o.reviewNote ? `: ${o.reviewNote}` : ''}. Fix the points and submit again.</Notice>}
      {o && !editable && <Notice type="info">This opportunity is with RNI or live, so details are locked. {o.status === 'submitted' ? 'Withdraw it to make changes.' : ''}</Notice>}
      <Notice type={msg?.[0]}>{msg?.[1]}</Notice>
      {missing.length > 0 && <Notice type="err">Still needed: {missing.join(' · ')}</Notice>}

      {card('1. Basic information', <>
        <div style={grid2}>{text('projectName', 'Project name', { required: true, maxLength: 160 })}{text('title', 'Opportunity title', { required: true, maxLength: 160 })}</div>
        {area('description', 'Project description', 5, 5000)}
        <div style={grid2}>{pick('category', 'Property category', CATEGORY_LABEL)}{pick('projectStatus', 'Current project status', PROJECT_STATUS_LABEL)}</div>
        <div style={grid2}>{text('city', 'City', { maxLength: 80 })}{text('locality', 'Locality', { maxLength: 120 })}</div>
        {text('address', 'Full address', { maxLength: 400 })}
        {text('mapUrl', 'Google Maps link', { placeholder: 'https://maps.google.com/…', maxLength: 500 })}
        <div style={grid2}>{text('totalProjectValuePaise', 'Total project value (₹)', { inputMode: 'decimal' })}{text('expectedCompletion', 'Expected completion', { type: 'date' })}</div>
        {area('providerDetails', 'About the builder / owner', 3, 1500)}
        <Field label="Project videos" hint="YouTube or Vimeo links, one per line (up to 5)"><textarea className="textarea" rows={2} value={f.videos} onChange={set('videos')} disabled={dis} /></Field>
      </>)}

      {card('2. Investment information', <>
        <div style={grid2}>{text('totalInvestmentPaise', 'Total investment required (₹)', { inputMode: 'decimal' })}{text('durationMonths', 'Investment duration (months)', { inputMode: 'numeric' })}</div>
        <div style={grid2}>{text('minInvestmentPaise', 'Minimum per investor (₹)', { inputMode: 'decimal' })}{text('maxInvestmentPaise', 'Maximum per investor (₹)', { inputMode: 'decimal' })}</div>
        <div style={grid2}>{text('startDate', 'Investment start date', { type: 'date' })}{text('closingDate', 'Expected closing date', { type: 'date' })}</div>
        <Field label="Investment model" hint="Pick one. Only that model's fields are shown and saved.">
          <select className="select" value={f.model} onChange={set('model')} disabled={dis}>
            {Object.entries(MODEL_LABEL).filter(([k]) => k !== 'fixed_return' || flags.fixedReturnListings).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        {f.model !== 'fixed_return' && <div style={grid2}>{text('sharePercent', f.model === 'revenue_sharing' ? 'Investor share of revenue (%)' : 'Investor share of net profit (%)', { inputMode: 'decimal', placeholder: '10' })}{pick('returnFrequency', 'Payout timing', FREQUENCY_LABEL)}</div>}
        {f.model !== 'fixed_return' && area('revenueDefinition', 'Which revenue is counted', 3, 1500)}
        {f.model === 'net_profit_sharing' && area('costDefinition', 'Which costs are deducted before profit', 3, 1500)}
        {f.model === 'fixed_return' && <div style={grid2}>{text('ratePercent', 'Proposed rate (%)', { inputMode: 'decimal' })}{pick('period', 'The rate applies', PERIOD_LABEL)}{pick('returnFrequency', 'Payout timing', FREQUENCY_LABEL)}</div>}
        {area('repaymentConditions', 'Repayment conditions')}
        {area('exitConditions', 'Exit conditions')}
        <Field label="Risk disclosure" required hint="Plain words about what could go wrong, including loss of the amount invested. Never describe a return as guaranteed."><textarea className="textarea" rows={4} maxLength={3000} value={f.riskDisclosure} onChange={set('riskDisclosure')} disabled={dis} /></Field>
      </>, 'Rates here are proposals. Investors see them labelled as proposed terms, never as promised returns.')}

      {!o ? <div><button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save draft and add photos & documents'}</button></div> : (<>
        {card('3. Photos', <>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            {o.images.map((u, i) => (
              <div key={u} style={{ position: 'relative' }}>
                <img src={u} alt={`Project photo ${i + 1}`} style={{ width: 120, height: 80, objectFit: 'cover', borderRadius: 6, display: 'block' }} />
                {editable && <button type="button" className="btn btn-xs btn-danger" style={{ position: 'absolute', top: 4, right: 4 }} onClick={() => dropImage(o.imageNames[i])} aria-label={`Remove photo ${i + 1}`}>×</button>}
              </div>
            ))}
          </div>
          {editable && <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || o.images.length >= 12} onChange={(e) => { addImage(e.target.files[0]); e.target.value = ''; }} />}
          <p className="muted small">JPG, PNG or WebP, up to 5 MB each, at most 12. Photos are public once the opportunity is published.</p>
        </>)}

        {card('4. Documents', <>
          <p className="muted small">Stored encrypted. RNI reviews them. Only the ones you choose to share are shown, and only to approved investors, after RNI has verified them.</p>
          {o.documents.length > 0 && (
            <div className="card table-wrap"><table className="tbl"><thead><tr><th>Type</th><th>File</th><th>Shared</th><th>RNI review</th><th></th></tr></thead><tbody>
              {o.documents.map((d) => (
                <tr key={d.id}>
                  <td className="small">{DOC_KIND_LABEL[d.kind]}</td><td className="small">{d.originalName}</td>
                  <td className="small">{d.visibility === 'investors' ? 'Approved investors' : 'Private'}</td>
                  <td className="small">{d.status}{d.reviewNote ? ` – ${d.reviewNote}` : ''}</td>
                  <td><div className="row" style={{ gap: 6 }}><button className="btn btn-xs btn-outline" onClick={() => openDoc(d)}>View</button>{(editable || d.status !== 'verified') && <button className="btn btn-xs btn-danger" onClick={() => dropDoc(d)}>Remove</button>}</div></td>
                </tr>
              ))}
            </tbody></table></div>
          )}
          {o.status !== 'closed' && (
            <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <Field label="Document type"><select className="select" value={docKind} onChange={(e) => setDocKind(e.target.value)}>{DOC_KINDS.map((k) => <option key={k} value={k}>{DOC_KIND_LABEL[k]}</option>)}</select></Field>
              <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={docShare} onChange={(e) => setDocShare(e.target.checked)} /> Share with approved investors once verified</label>
              <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => { addDoc(e.target.files[0]); e.target.value = ''; }} />
            </div>
          )}
          <p className="muted small">PDF, JPG, PNG or WebP, up to 8 MB. At least one ownership or land document is required.</p>
        </>)}

        {['approved', 'published', 'paused', 'closed'].includes(o.status) && card('Project updates', <ProjectUpdates opportunityId={o.id} />)}

        {o.termsHistory?.length > 1 && card('Terms history', <ul className="small" style={{ paddingLeft: 18 }}>{o.termsHistory.map((t) => <li key={t.version}>Version {t.version}, {new Date(t.at).toLocaleDateString('en-IN')}</li>)}</ul>)}
        {o.history?.length > 0 && card('Status history', <ul className="small" style={{ paddingLeft: 18 }}>{o.history.map((h, i) => <li key={i}>{h.from} → {h.to}, {new Date(h.at).toLocaleString('en-IN')}{h.note ? ` – ${h.note}` : ''}</li>)}</ul>)}

        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          {editable && <button className="btn btn-outline" onClick={save} disabled={busy}>Save draft</button>}
          {editable && <button className="btn btn-primary" onClick={() => act('submit')} disabled={busy}>Submit for RNI review</button>}
          {o.status === 'submitted' && <button className="btn btn-outline" onClick={() => act('withdraw')} disabled={busy}>Withdraw</button>}
          {o.status === 'approved' && !o.adminHold && <button className="btn btn-primary" onClick={() => act('publish')} disabled={busy}>Publish</button>}
          {o.status === 'published' && <button className="btn btn-outline" onClick={() => act('pause')} disabled={busy}>Pause</button>}
          {o.status === 'paused' && !o.adminHold && <button className="btn btn-primary" onClick={() => act('resume')} disabled={busy}>Resume</button>}
          {['approved', 'published', 'paused'].includes(o.status) && !o.adminHold && <button className="btn btn-danger" onClick={() => window.confirm('Close this opportunity? It cannot be reopened.') && act('close')} disabled={busy}>Close</button>}
        </div>
      </>)}
    </div>
  );
}
