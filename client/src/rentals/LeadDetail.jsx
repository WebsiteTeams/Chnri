import { useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { LoadError, PageLoader } from '../components/ui.jsx';
import { Edit, Phone, Plus, Whatsapp } from '../components/Icons.jsx';
import { rupees } from '../utils/format.js';
import { sharingLabel } from '../utils/rental.js';
import { LEAD_SOURCES, LEAD_STAGES, VISIT_STATUS, dayText, labelOf, manualStages, timeText, whatsappLink } from '../utils/rentalCrm.js';
import AllocateDialog from './AllocateDialog.jsx';
import { LeadDialog, LostDialog, VisitDialog } from './LeadDialogs.jsx';
import { useLoad } from './forms.jsx';

export default function LeadDetail() {
  const { id } = useParams();
  const { org, properties, reloadProperties } = useOutletContext();
  const toast = useToast();
  const nav = useNavigate();
  const base = `/rentals/organizations/${org.id}`;
  const { data, error, reload } = useLoad(`${base}/leads/${id}`);
  const [kept, setKept] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (data && data !== kept) setKept(data);
  const view = data || (kept?.data.id === id ? kept : null);
  if (error) return <LoadError title="We could not open this enquiry" message={error} onRetry={reload} />;
  if (!view) return <PageLoader label="Loading enquiry…" />;

  const l = view.data;
  const can = (p) => org.permissions.includes(p);
  const manage = can('lead.manage');
  const done = async (message) => { toast.success(message); setDialog(null); reload(); reloadProperties(); };
  const shared = { org, onClose: () => setDialog(null), onDone: done };

  async function run(work, message) {
    setBusy(true);
    try { await work(); if (message) toast.success(message); reload(); return true; } catch (e) { toast.error(errMsg(e)); return false; } finally { setBusy(false); }
  }
  const stage = (value) => (value === 'lost' ? setDialog({ kind: 'lost' }) : run(() => api.post(`${base}/leads/${id}/stage`, { stage: value }), 'Stage updated'));
  const addNote = async (e) => {
    e.preventDefault();
    if (note.trim() && await run(() => api.post(`${base}/leads/${id}/notes`, { text: note }), 'Note added')) setNote('');
  };
  async function startBooking() {
    setBusy(true);
    try {
      const { data: r } = await api.post(`${base}/leads/${id}/tenant`);
      if (can('booking.manage')) setDialog({ kind: 'book', tenant: r.data }); else nav(`/rentals/tenants/${r.data.id}`);
      reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  const facts = [
    ['Property', l.property_name], ['Source', labelOf(LEAD_SOURCES, l.source)], ['Sharing wanted', l.sharing && sharingLabel(l.sharing)], ['Category wanted', l.room_category],
    ['Budget', l.budget !== null && rupees(l.budget)], ['Move in by', l.move_in_by && dayText(l.move_in_by)], ['Assigned to', l.assigned_name || 'Nobody yet'],
    ['Next follow-up', l.follow_up_at && timeText(l.follow_up_at)], ['Lost because', l.lost_reason],
  ].filter(([, v]) => v);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <div className="row wrap" style={{ gap: 8 }}>
            <h2>{l.name}</h2>
            <span className={`badge ${l.stage === 'booked' ? 'badge-green' : l.stage === 'lost' ? 'badge-red' : 'badge-blue'}`}>{labelOf(LEAD_STAGES, l.stage)}</span>
            {l.overdue && <span className="badge badge-red">Follow-up overdue</span>}
          </div>
          <p className="muted small">{l.phone}{l.email && ` · ${l.email}`}</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <a className="btn btn-sm btn-outline" href={`tel:${l.phone}`}><Phone /> Call</a>
          {whatsappLink(l.phone) && <a className="btn btn-sm btn-outline" href={whatsappLink(l.phone)} target="_blank" rel="noopener noreferrer"><Whatsapp /> WhatsApp</a>}
          {manage && <button type="button" className="btn btn-sm btn-outline" onClick={() => setDialog({ kind: 'edit' })}><Edit /> Edit</button>}
          {l.tenant_id && can('tenant.view') && <Link className="btn btn-sm btn-outline" to={`/rentals/tenants/${l.tenant_id}`}>Tenant record</Link>}
          {l.stage !== 'booked' && l.stage !== 'lost' && can('tenant.manage') && <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={startBooking}>{can('booking.manage') ? 'Book a bed' : 'Register as tenant'}</button>}
        </div>
      </div>

      <section className="card card-p stack">
        {manage && l.stage !== 'booked' && (
          <label className="row wrap" style={{ gap: 10 }}>
            <b>Stage</b>
            <select className="select rn-status" value={l.stage} disabled={busy} onChange={(e) => stage(e.target.value)}>{manualStages.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
          </label>
        )}
        <dl className="facts-list">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </section>

      <section className="card card-p stack">
        <div className="row-between">
          <h3>Property visits</h3>
          {manage && !['lost', 'booked'].includes(l.stage) && <button type="button" className="btn btn-sm btn-outline" onClick={() => setDialog({ kind: 'visit' })}><Plus /> Schedule visit</button>}
        </div>
        {view.visits.length === 0 ? <p className="small muted">No visits yet.</p> : (
          <ul className="rn-history">
            {view.visits.map((v) => (
              <li key={v.id}>
                <div className="row-between">
                  <span><b>{timeText(v.scheduled_at)}</b> <small>{[v.notes, v.outcome].filter(Boolean).join(' · ')}</small></span>
                  <span className="row wrap" style={{ gap: 6 }}>
                    <span className={`badge ${VISIT_STATUS[v.status][1]}`}>{VISIT_STATUS[v.status][0]}</span>
                    {manage && v.status === 'scheduled' && (
                      <>
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ kind: 'visit', visit: { ...v, mode: 'complete' } })}>Completed</button>
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => setDialog({ kind: 'visit', visit: v })}>Reschedule</button>
                        <button type="button" className="btn btn-sm btn-outline" disabled={busy} onClick={() => run(() => api.put(`${base}/visits/${v.id}`, { status: 'no_show' }), 'Marked as not attended')}>No show</button>
                        <button type="button" className="btn btn-sm btn-outline" disabled={busy} onClick={() => run(() => api.put(`${base}/visits/${v.id}`, { status: 'cancelled' }), 'Visit cancelled')}>Cancel</button>
                      </>
                    )}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card card-p stack">
        <h3>Notes</h3>
        {manage && (
          <form className="row wrap" style={{ gap: 8 }} onSubmit={addNote}>
            <input className="input rn-grow" aria-label="New note" placeholder="Add a note or remark" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="submit" className="btn btn-dark" disabled={busy || !note.trim()}>Add note</button>
          </form>
        )}
        {view.notes.length === 0 ? <p className="small muted">No notes yet.</p> : <ul className="rn-history">{view.notes.map((n) => <li key={n.id}><span style={{ whiteSpace: 'pre-line' }}>{n.text}</span><small>{n.author} · {timeText(n.at)}</small></li>)}</ul>}
      </section>

      <section className="card card-p stack">
        <h3>Timeline</h3>
        <ul className="rn-history">{view.timeline.map((x, i) => <li key={`${x.at}-${i}`}><b>{x.text}</b><small>{x.actor} · {timeText(x.at)}</small></li>)}</ul>
      </section>

      {dialog?.kind === 'edit' && <LeadDialog {...shared} properties={properties} lead={l} />}
      {dialog?.kind === 'lost' && <LostDialog {...shared} lead={l} />}
      {dialog?.kind === 'visit' && <VisitDialog {...shared} lead={l} visit={dialog.visit} />}
      {dialog?.kind === 'book' && <AllocateDialog {...shared} properties={properties} tenant={dialog.tenant} leadId={id} mode="book" />}
    </div>
  );
}
