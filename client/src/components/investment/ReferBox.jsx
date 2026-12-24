import { useEffect, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Field, Notice } from '../ui.jsx';

/** Shown on an opportunity page to approved investment consultants only. */
export default function ReferBox({ opportunityId }) {
  const { isAuthed, user } = useAuth();
  const [ok, setOk] = useState(false);
  const [f, setF] = useState({ email: '', note: '' });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isAuthed || user?.role !== 'agent') { setOk(false); return; }
    api.get('/investments/me').then((r) => setOk(r.data.data.roles.consultant.status === 'approved')).catch(() => setOk(false));
  }, [isAuthed, user?.role]);
  if (!ok) return null;

  const send = async (e) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    try {
      const r = await api.post('/investments/referrals/mine', { opportunityId, email: f.email.trim(), ...(f.note.trim() ? { note: f.note.trim() } : {}) });
      setMsg(['ok', r.data.message]); setF({ email: '', note: '' });
    } catch (x) { setMsg(['err', errMsg(x)]); } finally { setBusy(false); }
  };

  return (
    <section className="card card-p">
      <h3 style={{ marginTop: 0 }}>Refer to an investor</h3>
      <form onSubmit={send} className="stack" style={{ gap: 10 }}>
        <Field label="Investor’s email" required><input className="input" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Note (optional)" hint="Describe the opportunity as listed. Do not promise or guarantee returns."><textarea className="textarea" rows={2} maxLength={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        <Notice type={msg?.[0]}>{msg?.[1]}</Notice>
        <div><button className="btn btn-outline btn-sm" disabled={busy}>{busy ? 'Sending…' : 'Send referral'}</button></div>
        <p className="tiny muted">The investor is asked to accept. Nothing is shared with them or the provider until they do.</p>
      </form>
    </section>
  );
}
