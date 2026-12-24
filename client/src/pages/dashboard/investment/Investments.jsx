// The member's Investment hub: apply for the investor, provider or consultant
// role on the account they already have, and see where each application stands.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MyComplaints } from '../../../components/investment/Complaints.jsx';
import api, { apiBase, errMsg, TOKEN_KEY } from '../../../api/client.js';
import { DOC_KIND_LABEL } from '../../../utils/investment.js';
import { Field, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { shortDate } from '../../../utils/format.js';

const ROLES = {
  investor: { title: 'Investor', blurb: 'Explore verified investment opportunities and express interest. Needs a short profile and admin verification.' },
  provider: { title: 'Investment provider', blurb: 'Builders and property owners can publish opportunities and receive investor enquiries.' },
  consultant: { title: 'Investment consultant', blurb: 'Approved agents can refer opportunities to investors, with each investor’s consent.' },
};
const STATUS = {
  none: ['Not applied', 'badge-outline'], pending: ['Under review', 'badge-gold'], approved: ['Approved', 'badge-green'],
  changes_requested: ['Changes requested', 'badge-gold'], rejected: ['Not approved', 'badge-red'], suspended: ['Suspended', 'badge-red'],
};

function ApplyForm({ role, me, disclaimer, onDone }) {
  const prior = me[role] || {};
  const [v, setV] = useState({ investorType: prior.investorType || 'individual', city: prior.city || '', occupation: prior.occupation || '',
    organisation: prior.organisation || '', reraId: prior.reraId || '', about: prior.about || '', firmName: prior.firmName || '', experienceYears: prior.experienceYears ?? '' });
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== '' && x != null));
    const details = role === 'investor' ? clean({ investorType: v.investorType, city: v.city, occupation: v.occupation })
      : role === 'provider' ? clean({ organisation: v.organisation, reraId: v.reraId, about: v.about })
        : clean({ firmName: v.firmName, reraId: v.reraId, about: v.about, experienceYears: v.experienceYears === '' ? '' : Number(v.experienceYears) });
    try { await api.post(`/investments/me/${role}/apply`, { details, acceptDisclaimer: true }); onDone(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="stack" style={{ gap: 12, marginTop: 12 }}>
      {role === 'investor' && (<>
        <Field label="I am investing as" required>
          <select className="select" value={v.investorType} onChange={set('investorType')}>
            <option value="individual">An individual</option><option value="company">A company</option><option value="trust">A trust</option><option value="other">Other</option>
          </select>
        </Field>
        <Field label="City" required><input className="input" value={v.city} onChange={set('city')} minLength={2} maxLength={80} required /></Field>
        <Field label="Occupation"><input className="input" value={v.occupation} onChange={set('occupation')} maxLength={120} /></Field>
      </>)}
      {role === 'provider' && (<>
        <Field label="Organisation / project company" required><input className="input" value={v.organisation} onChange={set('organisation')} minLength={2} maxLength={160} required /></Field>
        <Field label="RERA registration"><input className="input" value={v.reraId} onChange={set('reraId')} maxLength={60} /></Field>
        <Field label="About your business"><textarea className="textarea" rows={3} value={v.about} onChange={set('about')} maxLength={1500} /></Field>
      </>)}
      {role === 'consultant' && (<>
        <Field label="Firm name"><input className="input" value={v.firmName} onChange={set('firmName')} maxLength={160} /></Field>
        <Field label="RERA registration"><input className="input" value={v.reraId} onChange={set('reraId')} maxLength={60} /></Field>
        <Field label="Years of experience"><input className="input" type="number" min="0" max="70" value={v.experienceYears} onChange={set('experienceYears')} /></Field>
        <Field label="About your practice"><textarea className="textarea" rows={3} value={v.about} onChange={set('about')} maxLength={1500} /></Field>
      </>)}
      <details>
        <summary className="small" style={{ cursor: 'pointer' }}>Read the investment disclaimer</summary>
        <p className="small muted" style={{ whiteSpace: 'pre-line', marginTop: 8 }}>{disclaimer}</p>
      </details>
      <label className="row small" style={{ gap: 8, alignItems: 'flex-start' }}>
        <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} style={{ marginTop: 3 }} />
        <span>I have read the disclaimer. I understand that returns are not guaranteed and that RNI does not hold or manage investor money.</span>
      </label>
      <Notice type="err">{err}</Notice>
      <div><button className="btn btn-primary" disabled={!accept || busy}>{busy ? 'Submitting…' : 'Submit for review'}</button></div>
    </form>
  );
}

function Kyc() {
  const [docs, setDocs] = useState(null);
  const [kind, setKind] = useState('kyc_identity');
  const [msg, setMsg] = useState(null);
  const load = () => api.get('/investments/me/kyc').then((r) => setDocs(r.data.data)).catch(() => setMsg(['err', 'Could not load your documents.']));
  useEffect(() => { load(); }, []);
  const upload = async (file) => {
    if (!file) return;
    setMsg(null);
    const fd = new FormData(); fd.append('kind', kind); fd.append('file', file);
    try { await api.post('/investments/me/kyc', fd, { headers: { 'Content-Type': 'multipart/form-data' } }); load(); } catch (e) { setMsg(['err', errMsg(e)]); }
  };
  const view = async (d) => {
    const r = await fetch(`${apiBase}/investments/me/kyc/${d.id}/file`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } });
    if (!r.ok) return window.alert('That document could not be opened.');
    window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener');
  };
  const remove = async (d) => { try { await api.delete(`/investments/me/kyc/${d.id}`); load(); } catch (e) { setMsg(['err', errMsg(e)]); } };
  return (
    <div className="card" style={{ padding: 18 }}>
      <h3 style={{ marginTop: 0 }}>Verification documents</h3>
      <p className="muted small">Identity and address papers RNI may ask for before approving you. They are stored encrypted and can be opened only by you and RNI administrators. They are never shown to providers or consultants.</p>
      <Notice type={msg?.[0]}>{msg?.[1]}</Notice>
      {docs?.length > 0 && (
        <div className="card table-wrap mt-1"><table className="tbl"><thead><tr><th>Type</th><th>File</th><th>Status</th><th></th></tr></thead><tbody>
          {docs.map((d) => (
            <tr key={d.id}><td className="small">{DOC_KIND_LABEL[d.kind]}</td><td className="small">{d.originalName}</td><td className="small">{d.status}{d.reviewNote ? ` – ${d.reviewNote}` : ''}</td>
              <td><div className="row" style={{ gap: 6 }}><button className="btn btn-xs btn-outline" onClick={() => view(d)}>View</button>{d.status !== 'verified' && <button className="btn btn-xs btn-danger" onClick={() => remove(d)}>Remove</button>}</div></td></tr>
          ))}
        </tbody></table></div>
      )}
      <div className="row mt-1" style={{ gap: 10, flexWrap: 'wrap' }}>
        <select className="select" style={{ maxWidth: 220 }} aria-label="Document type" value={kind} onChange={(e) => setKind(e.target.value)}>
          {['kyc_identity', 'kyc_address', 'kyc_business', 'kyc_other'].map((k) => <option key={k} value={k}>{DOC_KIND_LABEL[k]}</option>)}
        </select>
        <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" aria-label="Choose a file" onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
      </div>
    </div>
  );
}

export default function Investments() {
  const [me, setMe] = useState(null);
  const [settings, setSettings] = useState(null);
  const [open, setOpen] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    Promise.all([api.get('/investments/me'), api.get('/investments/settings')])
      .then(([a, b]) => { setMe(a.data.data); setSettings(b.data.data); setOpen(null); }).catch(() => setFailed(true));
  };
  useEffect(load, []);

  if (failed) return <LoadError message="Could not load your investment profile." onRetry={load} />;
  if (!me || !settings) return <PageLoader label="Loading…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <h2>Investments</h2>
        <p className="muted small mt-1">Use your existing RNI account to take part. RNI introduces investors and providers; it does not hold or manage money, and nothing here is a guaranteed return.</p>
      </div>
      {Object.entries(ROLES).map(([role, info]) => {
        const r = me.roles[role];
        const [label, cls] = STATUS[r.status] || STATUS.none;
        const elig = me.eligibility[role];
        const canApply = elig.ok && ['none', 'rejected', 'changes_requested'].includes(r.status);
        return (
          <div className="card" key={role} style={{ padding: 18 }}>
            <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0 }}>{info.title}</h3>
              <span className={`badge ${cls}`}>{label}</span>
            </div>
            <p className="muted small mt-1">{info.blurb}</p>
            {r.reason && <Notice type={r.status === 'approved' ? 'info' : 'err'}>{r.reason}</Notice>}
            {r.appliedAt && <p className="muted small mt-1">Applied {shortDate(r.appliedAt)}{r.decidedAt ? ` · decided ${shortDate(r.decidedAt)}` : ''}</p>}
            {!elig.ok && r.status === 'none' && <p className="muted small mt-1">{elig.why}.</p>}
            {canApply && open !== role && (
              <button className="btn btn-outline btn-sm mt-1" onClick={() => setOpen(role)}>{r.status === 'none' ? 'Apply' : 'Update and re-apply'}</button>
            )}
            {open === role && <ApplyForm role={role} me={me} disclaimer={settings.disclaimer} onDone={load} />}
          </div>
        );
      })}
      {(me.roles.investor.status === 'approved' || me.roles.provider.status === 'approved' || me.roles.consultant.status === 'approved') && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {me.roles.investor.status === 'approved' && <Link className="btn btn-outline btn-sm" to="/dashboard/investor">Investor dashboard</Link>}
          {me.roles.provider.status === 'approved' && <Link className="btn btn-outline btn-sm" to="/dashboard/provider/investments">Provider dashboard</Link>}
          {me.roles.consultant.status === 'approved' && <Link className="btn btn-outline btn-sm" to="/dashboard/investment-consultant">Consultant dashboard</Link>}
        </div>
      )}
      <MyComplaints />
      <Kyc />
    </div>
  );
}
