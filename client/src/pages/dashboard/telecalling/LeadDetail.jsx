import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Field, LoadError, PageLoader } from '../../../components/ui.jsx';
import { TELECALLING_STATUS, DISPOSITION_LABEL, CHANNEL_LABEL } from '../../../utils/format.js';
import { StatusBadge, dateTime, isPast, callOutcome } from './common.jsx';

const SETTABLE = ['contacted', 'interested', 'not-interested', 'follow-up', 'site-visit-requested', 'site-visit-scheduled', 'converted', 'lost'];
const NEEDS_REASON = ['not-interested', 'converted', 'lost'];
const FINISHED = ['converted', 'lost'];

/** A card holding one small form; `onSubmit` returns a promise. */
function ActionCard({ title, button, busy, onSubmit, children }) {
  return (
    <form className="card card-p stack" style={{ gap: 10 }} aria-label={title} onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <h3>{title}</h3>
      {children}
      <button className="btn btn-primary btn-sm" disabled={busy}>{button}</button>
    </form>
  );
}

export default function LeadDetail() {
  const { leadId } = useParams();
  const toast = useToast();
  const [lead, setLead] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [call, setCall] = useState({ disposition: '', note: '' });
  const [status, setStatus] = useState({ status: '', note: '' });
  const [note, setNote] = useState('');
  const [follow, setFollow] = useState({ due: '', note: '' });

  const url = `/telecalling/me/leads/${leadId}`;
  const load = useCallback(() => api.get(url)
    .then((r) => { setLead(r.data.data); setError(''); })
    .catch((e) => { setError(errMsg(e)); setLead(null); }), [url]);
  useEffect(() => { load(); }, [load]);

  async function run(action, done, reset) {
    setBusy(true);
    try { await action(); toast.success(done); reset?.(); await load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  if (error) return <LoadError title="We could not open this lead" message={error} onRetry={load} />;
  if (!lead) return <PageLoader label="Opening the lead…" />;

  const finished = FINISHED.includes(lead.status);
  const pending = lead.follow_up;
  const dueIso = () => new Date(follow.due).toISOString();
  const clearFollow = () => setFollow({ due: '', note: '' });

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Link to="/dashboard/telecalling/leads" className="small">← My leads</Link>

      <div className="card card-p stack" style={{ gap: 6 }}>
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h2>{lead.name}</h2>
          <StatusBadge status={lead.status} />
        </div>
        <a href={`tel:${lead.phone}`}>{lead.phone}</a>
        {lead.calling_available && !finished && (
          <button type="button" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy}
                  onClick={() => run(() => api.post(`${url}/dial`), 'Check your phone: Superfone is placing the call')}>Call with Superfone</button>
        )}
        {lead.email && <span className="small">{lead.email}</span>}
        <span className="small">{lead.about || 'General enquiry'} · {CHANNEL_LABEL[lead.channel]}</span>
        {lead.message && <p className="small muted">{lead.message}</p>}
        {lead.last_contacted_at && <span className="tiny muted">Last spoken to {dateTime(lead.last_contacted_at)}</span>}
        {finished && <p className="small strong">This lead is closed. Ask your administrator to reopen it if that is a mistake.</p>}
      </div>

      <div className="grid g-2" style={{ gap: 14, alignItems: 'start' }}>
        {!finished && (
          <ActionCard title="Record a call" button="Save call" busy={busy}
                      onSubmit={() => run(() => api.post(`${url}/calls`, call), 'Call saved', () => setCall({ disposition: '', note: '' }))}>
            <Field label="What happened" required>
              <select className="input" value={call.disposition} onChange={(e) => setCall((c) => ({ ...c, disposition: e.target.value }))} required>
                <option value="">Choose…</option>
                {Object.entries(DISPOSITION_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </Field>
            <Field label="Call note">
              <textarea className="textarea" rows={2} maxLength={1000} value={call.note} onChange={(e) => setCall((c) => ({ ...c, note: e.target.value }))} />
            </Field>
          </ActionCard>
        )}

        {!finished && (
          <ActionCard title="Change status" button="Update status" busy={busy}
                      onSubmit={() => run(() => api.post(`${url}/status`, status), 'Status updated', () => setStatus({ status: '', note: '' }))}>
            <Field label="New status" required>
              <select className="input" value={status.status} onChange={(e) => setStatus((s) => ({ ...s, status: e.target.value }))} required>
                <option value="">Choose…</option>
                {SETTABLE.filter((s) => s !== lead.status).map((s) => <option key={s} value={s}>{TELECALLING_STATUS[s].label}</option>)}
              </select>
            </Field>
            <Field label="Reason or note" required={NEEDS_REASON.includes(status.status)}>
              <textarea className="textarea" rows={2} maxLength={1000} value={status.note} required={NEEDS_REASON.includes(status.status)}
                        onChange={(e) => setStatus((s) => ({ ...s, note: e.target.value }))} />
            </Field>
          </ActionCard>
        )}

        {!finished && (
          <ActionCard title="Follow-up" button={pending ? 'Reschedule' : 'Schedule follow-up'} busy={busy}
                      onSubmit={() => (pending
                        ? run(() => api.patch(`/telecalling/me/followups/${pending.id}`, { action: 'reschedule', due_at: dueIso() }), 'Follow-up moved', clearFollow)
                        : run(() => api.post(`${url}/followups`, { due_at: dueIso(), note: follow.note }), 'Follow-up scheduled', clearFollow))}>
            {pending && (
              <>
                <p className="small">
                  <b>{isPast(pending.due_at) ? 'Overdue since' : 'Due'}</b> {dateTime(pending.due_at)}{pending.note ? ` · ${pending.note}` : ''}
                </p>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn btn-sm btn-outline" disabled={busy}
                          onClick={() => run(() => api.patch(`/telecalling/me/followups/${pending.id}`, { action: 'complete' }), 'Follow-up completed')}>Mark done</button>
                  <button type="button" className="btn btn-sm btn-ghost" disabled={busy}
                          onClick={() => run(() => api.patch(`/telecalling/me/followups/${pending.id}`, { action: 'cancel' }), 'Follow-up cancelled')}>Cancel it</button>
                </div>
              </>
            )}
            <Field label={pending ? 'Move to' : 'Date and time'} required>
              <input type="datetime-local" className="input" value={follow.due} onChange={(e) => setFollow((f) => ({ ...f, due: e.target.value }))} required />
            </Field>
            {!pending && (
              <Field label="Follow-up note">
                <input className="input" maxLength={500} value={follow.note} onChange={(e) => setFollow((f) => ({ ...f, note: e.target.value }))} />
              </Field>
            )}
          </ActionCard>
        )}

        <ActionCard title="Add a note" button="Save note" busy={busy}
                    onSubmit={() => run(() => api.post(`${url}/notes`, { note }), 'Note saved', () => setNote(''))}>
          <Field label="Note" required hint="Only RNI's team sees this.">
            <textarea className="textarea" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} required />
          </Field>
        </ActionCard>
      </div>

      {lead.calls.length > 0 && (
        <div className="card card-p stack" style={{ gap: 10 }}>
          <div className="row-between">
            <h3>Calls</h3>
            <button type="button" className="btn btn-xs btn-ghost" onClick={load}>Refresh</button>
          </div>
          <ul className="stack" style={{ gap: 8 }}>
            {lead.calls.map((c) => (
              <li key={c.id}>
                <div className="small">{callOutcome(c)}</div>
                <div className="tiny muted">{dateTime(c.called_at)}{c.direction === 'inbound' ? ' · Incoming' : ''}</div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card card-p stack" style={{ gap: 10 }}>
        <h3>Timeline</h3>
        {lead.activity.length === 0 ? <p className="small muted">Nothing recorded yet.</p> : (
          <ul className="stack" style={{ gap: 10 }}>
            {lead.activity.map((a) => (
              <li key={a.id}>
                <div className="small">{a.text}</div>
                <div className="tiny muted">{a.by || 'System'} · {dateTime(a.at)}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
