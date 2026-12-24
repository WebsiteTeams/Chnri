// One enquiry, for either side: status and its history, the conversation,
// meetings, and (for the provider) the investor's details, notes and status controls.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Field, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { ENQUIRY_STATUS, MEETING_MODE, PREFERENCE_LABEL, PROVIDER_STATUS_STEPS, paiseLabel } from '../../../utils/investment.js';

const stamp = (d) => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const ENDED = ['closed', 'rejected', 'cancelled'];

export default function EnquiryDetail({ side }) {
  const { id } = useParams();
  const nav = useNavigate();
  const investor = side === 'investor';
  const door = `/investments/enquiries/${investor ? 'mine' : 'received'}/${id}`;
  const [e, setE] = useState(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [meet, setMeet] = useState({ at: '', mode: 'video', where: '', note: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get(door).then((r) => setE(r.data.data)).catch(() => setFailed(true)); }, [door]);
  const run = async (fn, ok) => { setBusy(true); setMsg(null); try { const r = await fn(); if (r?.data?.data) setE(r.data.data); if (ok) setMsg(['ok', ok]); return true; } catch (x) { setMsg(['err', errMsg(x)]); return false; } finally { setBusy(false); } };

  if (failed) return <LoadError title="Enquiry not found" message="It may not exist, or it belongs to someone else." />;
  if (!e) return <PageLoader label="Loading…" />;
  const [label, cls] = ENQUIRY_STATUS[e.status];
  const ended = ENDED.includes(e.status);
  const locked = ['agreement_signed', 'investment_confirmed'].includes(e.status);
  const back = investor ? '/dashboard/investor/enquiries' : '/dashboard/provider/investments/enquiries';

  const send = async (ev) => { ev.preventDefault(); if (!text.trim()) return; if (await run(() => api.post(`${door}/messages`, { text: text.trim() }))) setText(''); };
  const addNote = async (ev) => { ev.preventDefault(); if (!note.trim()) return; if (await run(() => api.post(`${door}/notes`, { text: note.trim() }), 'Note saved.')) setNote(''); };
  const setStatus = (status) => {
    let n; if (status === 'rejected') { n = window.prompt('Reason (the investor will see this):'); if (!n?.trim()) return; }
    run(() => api.post(`${door}/status`, { status, note: n?.trim() }), 'Status updated.');
  };
  const schedule = async (ev) => {
    ev.preventDefault();
    if (!meet.at) return setMsg(['err', 'Choose a date and time']);
    const body = { at: new Date(meet.at).toISOString(), mode: meet.mode, ...(meet.where.trim() ? { where: meet.where.trim() } : {}), ...(meet.note.trim() ? { note: meet.note.trim() } : {}) };
    if (await run(() => api.post(`${door}/meetings`, body), investor ? 'Meeting requested.' : 'Meeting scheduled.')) setMeet({ at: '', mode: 'video', where: '', note: '' });
  };
  const box = (title, children) => <section className="card card-p stack" style={{ gap: 10 }}><h3 style={{ margin: 0 }}>{title}</h3>{children}</section>;
  const who = (from) => (from === 'investor' ? (investor ? 'You' : 'Investor') : (investor ? 'Provider' : 'You'));

  return (
    <div className="stack" style={{ gap: 18, maxWidth: 900 }}>
      <Link to={back} className="small">← All enquiries</Link>
      <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2>{e.enquiryId}</h2>
          <p className="muted small mt-1">{e.opportunity?.status === 'published' ? <Link to={`/investments/${e.opportunity.slug || e.opportunity.id}`}>{e.opportunity.title}</Link> : e.opportunity?.title} · {paiseLabel(e.amountPaise)} · {PREFERENCE_LABEL[e.preference]}{e.durationMonths ? ` · ${e.durationMonths} months` : ''}</p>
        </div>
        <span className={`badge ${cls}`}>{label}</span>
      </div>
      <Notice type="info">An enquiry is not a confirmed investment or a payment commitment. Nothing here moves money.</Notice>
      <Notice type={msg?.[0]}>{msg?.[1]}</Notice>

      {!investor && box('Investor', <>
        <p><b>{e.investor.name}</b>{e.investor.investorType ? ` · ${e.investor.investorType}` : ''}{e.investor.city ? ` · ${e.investor.city}` : ''}{e.investor.occupation ? ` · ${e.investor.occupation}` : ''}</p>
        {e.shareContact ? <p className="small">Phone {e.investor.phone} · Email {e.investor.email}</p> : <p className="small muted">The investor has not shared contact details. Use the messages below.</p>}
        {e.message && <p className="small" style={{ whiteSpace: 'pre-line' }}>“{e.message}”</p>}
      </>)}
      {investor && e.message && box('Your message', <p className="small" style={{ whiteSpace: 'pre-line' }}>{e.message}</p>)}

      {!investor && !ended && !locked && box('Update status', <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {PROVIDER_STATUS_STEPS.filter(([k]) => k !== e.status).map(([k, l]) => <button key={k} className="btn btn-sm btn-outline" disabled={busy} onClick={() => setStatus(k)}>{l}</button>)}
        <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => setStatus('rejected')}>Reject</button>
        <button className="btn btn-sm btn-outline" disabled={busy} onClick={() => window.confirm('Close this enquiry?') && setStatus('closed')}>Close</button>
      </div>)}
      {!investor && !ended && !['new', 'viewed'].includes(e.status) && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-primary" disabled={busy} onClick={async () => { setBusy(true); try { const r = await api.post('/investments/agreements/provider', { enquiryId: e.id }); nav(`/dashboard/provider/investments/agreements/${r.data.data.id}`); } catch (x) { setMsg(['err', errMsg(x)]); setBusy(false); } }}>Start an agreement</button>
          <Link className="btn btn-sm btn-outline" to="/dashboard/provider/investments/agreements">View agreements</Link>
        </div>
      )}
      {investor && !ended && !locked && <div><button className="btn btn-sm btn-danger" disabled={busy} onClick={() => window.confirm('Cancel this enquiry?') && run(() => api.post(`${door}/cancel`, {}), 'Enquiry cancelled.')}>Cancel enquiry</button></div>}

      {box('Messages', <>
        {e.messages.length === 0 ? <p className="muted small">No messages yet.</p> : (
          <div className="stack" style={{ gap: 8 }}>
            {e.messages.map((m, i) => (
              <div key={i} style={{ alignSelf: m.from === (investor ? 'investor' : 'provider') ? 'flex-end' : 'flex-start', maxWidth: '85%', background: m.from === (investor ? 'investor' : 'provider') ? 'var(--primary-50, #efeafc)' : 'var(--bg-soft, #f3f4f8)', padding: '8px 12px', borderRadius: 10 }}>
                <div className="tiny muted">{who(m.from)} · {stamp(m.at)}</div><div className="small" style={{ whiteSpace: 'pre-line' }}>{m.text}</div>
              </div>
            ))}
          </div>
        )}
        {!ended && <form onSubmit={send} className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
          <textarea className="textarea" rows={2} style={{ flex: 1 }} maxLength={2000} placeholder="Write a message" aria-label="Message" value={text} onChange={(x) => setText(x.target.value)} />
          <button className="btn btn-primary" disabled={busy || !text.trim()}>Send</button>
        </form>}
      </>)}

      {box('Meetings', <>
        {e.meetings.filter((m) => m.status !== 'cancelled').length === 0 ? <p className="muted small">No meetings.</p> : (
          <ul className="stack" style={{ gap: 8, paddingLeft: 0, listStyle: 'none' }}>
            {e.meetings.filter((m) => m.status !== 'cancelled').map((m) => (
              <li key={m.id} className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span className="small"><b>{stamp(m.at)}</b> · {MEETING_MODE[m.mode]}{m.where ? <> · {/^https:\/\//.test(m.where) ? <a href={m.where} target="_blank" rel="noopener noreferrer">meeting link</a> : m.where}</> : null} · {m.status === 'requested' ? `requested by ${m.by === 'investor' ? (investor ? 'you' : 'the investor') : (investor ? 'the provider' : 'you')}` : 'scheduled'}{m.note ? ` · ${m.note}` : ''}</span>
                <span className="row" style={{ gap: 6 }}>
                  {!investor && m.status === 'requested' && <button className="btn btn-xs btn-primary" disabled={busy} onClick={() => run(() => api.post(`${door}/meetings/${m.id}/confirm`, {}), 'Meeting confirmed.')}>Confirm</button>}
                  <button className="btn btn-xs btn-outline" disabled={busy} onClick={() => run(() => api.post(`${door}/meetings/${m.id}/cancel`, {}))}>Cancel</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {!ended && (
          <form onSubmit={schedule} className="stack" style={{ gap: 8 }}>
            <b className="small">{investor ? 'Request a meeting' : 'Schedule a meeting'}</b>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
              <Field label="Date and time"><input className="input" type="datetime-local" value={meet.at} onChange={(x) => setMeet({ ...meet, at: x.target.value })} /></Field>
              <Field label="How"><select className="select" value={meet.mode} onChange={(x) => setMeet({ ...meet, mode: x.target.value })}>{Object.entries(MEETING_MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              {meet.mode !== 'phone' && <Field label={meet.mode === 'video' ? 'Meeting link (https://…)' : 'Address'}><input className="input" value={meet.where} onChange={(x) => setMeet({ ...meet, where: x.target.value })} maxLength={300} /></Field>}
            </div>
            <Field label="Note"><input className="input" value={meet.note} onChange={(x) => setMeet({ ...meet, note: x.target.value })} maxLength={500} /></Field>
            <div><button className="btn btn-outline btn-sm" disabled={busy}>{investor ? 'Request meeting' : 'Schedule meeting'}</button></div>
          </form>
        )}
      </>)}

      {!investor && box('Private notes', <>
        <p className="muted small">Only you can see these. The investor cannot.</p>
        {e.notes.map((n, i) => <p key={i} className="small"><span className="muted">{stamp(n.at)}</span> — {n.text}</p>)}
        <form onSubmit={addNote} className="row" style={{ gap: 8 }}>
          <input className="input" style={{ flex: 1 }} maxLength={1000} placeholder="Add a note" aria-label="Note" value={note} onChange={(x) => setNote(x.target.value)} />
          <button className="btn btn-outline" disabled={busy || !note.trim()}>Add</button>
        </form>
      </>)}

      {box('History', <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
        {e.history.map((h, i) => <li key={i}>{h.from ? `${ENQUIRY_STATUS[h.from][0]} → ` : ''}<b>{ENQUIRY_STATUS[h.to][0]}</b> · {who(h.by)} · {stamp(h.at)}{h.note ? ` · ${h.note}` : ''}</li>)}
      </ul>)}
    </div>
  );
}
