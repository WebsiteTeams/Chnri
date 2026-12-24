import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Field, Modal, Notice } from '../ui.jsx';
import { PREFERENCE_LABEL, paiseLabel, rupeesToPaise } from '../../utils/investment.js';

/** The "Express interest" button and its form. An enquiry is not an investment or a commitment. */
export default function ExpressInterest({ opportunity }) {
  const { isAuthed } = useAuth();
  const nav = useNavigate();
  const [status, setStatus] = useState(null); // the caller's investor status
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ amount: '', preference: 'flexible', durationMonths: '', message: '', shareContact: false, understood: false });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  useEffect(() => {
    if (!isAuthed) { setStatus(null); return; }
    api.get('/investments/me').then((r) => setStatus(r.data.data.roles.investor.status)).catch(() => setStatus('none'));
  }, [isAuthed]);

  if (!isAuthed) return <Link className="btn btn-primary" style={{ width: '100%' }} to={`/login?next=${encodeURIComponent(window.location.pathname)}`}>Sign in to express interest</Link>;
  if (status && status !== 'approved') {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <Notice type="info">{status === 'pending' ? 'Your investor profile is being reviewed. You can express interest once it is approved.' : 'You need an approved investor profile to express interest.'}</Notice>
        <Link className="btn btn-outline" to="/dashboard/investments">{status === 'pending' ? 'View my profile' : 'Set up investor profile'}</Link>
      </div>
    );
  }

  const submit = async (e) => {
    e.preventDefault(); setErr('');
    const amountPaise = rupeesToPaise(f.amount);
    if (!amountPaise) return setErr('Enter the amount as a number, such as 1000000');
    if (amountPaise < opportunity.minInvestmentPaise || amountPaise > opportunity.maxInvestmentPaise) return setErr(`The amount must be between ${paiseLabel(opportunity.minInvestmentPaise)} and ${paiseLabel(opportunity.maxInvestmentPaise)}`);
    const body = { opportunityId: opportunity.id, amountPaise, preference: f.preference, shareContact: f.shareContact, understood: true };
    if (f.durationMonths) body.durationMonths = Number(f.durationMonths);
    if (f.message.trim()) body.message = f.message.trim();
    setBusy(true);
    try { setDone((await api.post('/investments/enquiries/mine', body)).data.data); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };

  return (
    <>
      <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => setOpen(true)} disabled={!status}>Express interest</button>
      {open && (
        <Modal title="Express interest" onClose={() => setOpen(false)}>
          {done ? (
            <div className="stack" style={{ gap: 12 }}>
              <Notice type="ok">Your enquiry <b>{done.enquiryId}</b> has been sent to the provider.</Notice>
              <p className="small muted">This is not an investment or a commitment. The provider will respond through RNI. Do your own due diligence and take independent advice before signing anything.</p>
              <button className="btn btn-primary" onClick={() => nav('/dashboard/investor/enquiries')}>Track my enquiries</button>
            </div>
          ) : (
            <form onSubmit={submit} className="stack" style={{ gap: 12 }}>
              <p className="small muted">{opportunity.title}. This provider accepts {paiseLabel(opportunity.minInvestmentPaise)} to {paiseLabel(opportunity.maxInvestmentPaise)} per investor.</p>
              <Field label="Amount you are interested in (₹)" required><input className="input" inputMode="decimal" value={f.amount} onChange={set('amount')} required /></Field>
              <Field label="How would you like to invest?"><select className="select" value={f.preference} onChange={set('preference')}>{Object.entries(PREFERENCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <Field label="Preferred duration (months)"><input className="input" inputMode="numeric" value={f.durationMonths} onChange={set('durationMonths')} placeholder={`${opportunity.durationMonths}`} /></Field>
              <Field label="Message to the provider"><textarea className="textarea" rows={3} maxLength={1500} value={f.message} onChange={set('message')} /></Field>
              <label className="row small" style={{ gap: 8, alignItems: 'flex-start' }}>
                <input type="checkbox" checked={f.shareContact} onChange={set('shareContact')} style={{ marginTop: 3 }} />
                <span>Share my phone number and email with this provider. If you leave this off, you can still talk to them through RNI.</span>
              </label>
              <label className="row small" style={{ gap: 8, alignItems: 'flex-start' }}>
                <input type="checkbox" checked={f.understood} onChange={set('understood')} style={{ marginTop: 3 }} />
                <span>I understand that this is an enquiry only, not an investment, a payment or a commitment, and that returns are not guaranteed.</span>
              </label>
              <Notice type="err">{err}</Notice>
              <button className="btn btn-primary" disabled={busy || !f.understood}>{busy ? 'Sending…' : 'Send enquiry'}</button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
