import { useRef, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { LoadError, PageLoader } from '../components/ui.jsx';
import { Edit, Phone, Whatsapp } from '../components/Icons.jsx';
import { rupees } from '../utils/format.js';
import { BOOKING_STATUS, DOCUMENT_TYPES, KYC_STATUS, TENANT_STATUS, dayText, labelOf, timeText, whatsappLink } from '../utils/rentalCrm.js';
import AllocateDialog from './AllocateDialog.jsx';
import { AgreementDialog, CancelBookingDialog, CheckInDialog, MoveOutDialog, NoticeDialog } from './StayActions.jsx';
import { TenantDialog } from './Tenants.jsx';
import { Dialog, Input, useForm, useLoad, useSubmit } from './forms.jsx';

const Facts = ({ rows }) => <dl className="facts-list">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
const contactText = (c) => [c?.name, c?.relation, c?.phone].filter(Boolean).join(' · ');

function RejectDialog({ url, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ note: '' });
  const save = () => state.submit(async () => { await api.post(`${url}/kyc`, { status: 'rejected', note: form.note }); await onDone('Marked as rejected'); });
  return (
    <Dialog title="Reject identity check" onClose={onClose} state={state} onSubmit={save} label="Reject">
      <Input label="What is wrong" required maxLength={300} error={state.fields.note} {...bind('note')} />
    </Dialog>
  );
}

function Documents({ url, tenant, permissions, onChanged }) {
  const toast = useToast();
  const { data, error, reload } = useLoad(`${url}/documents`);
  const [type, setType] = useState('id_proof');
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [removing, setRemoving] = useState('');
  const file = useRef(null);
  const verifier = permissions.includes('tenant.verify');

  async function run(work, message) {
    setBusy(true);
    try { await work(); toast.success(message); reload(); onChanged(); return true; } catch (e) { toast.error(errMsg(e)); return false; } finally { setBusy(false); }
  }
  function upload(e) {
    e.preventDefault();
    const chosen = file.current.files[0];
    if (!chosen) { toast.error('Choose a file to upload'); return; }
    const body = new FormData();
    body.append('type', type);
    body.append('file', chosen);
    run(() => api.post(`${url}/documents`, body, { headers: { 'Content-Type': 'multipart/form-data' } }), 'Document uploaded').then((done) => { if (done) file.current.value = ''; });
  }
  async function view(doc) {
    // the tab is opened at once, while the browser still counts it as a click
    const tab = window.open('', '_blank');
    try {
      const response = await api.get(`${url}/documents/${doc.id}/file`, { responseType: 'blob' });
      const address = URL.createObjectURL(response.data);
      if (tab) { tab.opener = null; tab.location.href = address; }
      setTimeout(() => URL.revokeObjectURL(address), 60 * 1000);
    } catch (e) {
      tab?.close();
      toast.error('Could not open the document');
    }
  }

  return (
    <section className="card card-p stack">
      <div className="row-between">
        <h3>Identity and documents</h3>
        <span className={`badge ${KYC_STATUS[tenant.kyc_status][1]}`}>{KYC_STATUS[tenant.kyc_status][0]}</span>
      </div>
      <p className="tiny muted">Stored encrypted. Every opening is recorded. “Identity checked” means your team looked at the papers; it is not a government verification.</p>
      {tenant.profile?.kyc_note && <p className="small">{tenant.profile.kyc_note}</p>}
      {error ? <LoadError message={error} onRetry={reload} /> : !data ? <PageLoader /> : data.data.length === 0 ? <p className="small muted">No documents yet.</p> : (
        <ul className="rn-history">
          {data.data.map((d) => (
            <li key={d.id}>
              <div className="row-between">
                <span><b>{labelOf(DOCUMENT_TYPES, d.type)}</b> <small>{d.name} · {timeText(d.uploaded_at)}</small></span>
                <span className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn btn-sm btn-outline" onClick={() => view(d)}>View</button>
                  <button type="button" className="btn btn-sm btn-outline rn-danger" disabled={busy}
                          onClick={() => (removing === d.id ? run(() => api.delete(`${url}/documents/${d.id}`), 'Document removed') : setRemoving(d.id))}>{removing === d.id ? 'Confirm remove' : 'Remove'}</button>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="rn-filters" onSubmit={upload}>
        <select className="select" aria-label="Type of document" value={type} onChange={(e) => setType(e.target.value)}>{DOCUMENT_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        <input className="input rn-grow" type="file" aria-label="File" ref={file} accept=".pdf,.jpg,.jpeg,.png,.webp" />
        <button type="submit" className="btn btn-dark" disabled={busy}>Upload</button>
      </form>
      {verifier && (
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn btn-sm btn-primary" disabled={busy || tenant.kyc_status === 'verified'} onClick={() => run(() => api.post(`${url}/kyc`, { status: 'verified' }), 'Marked as checked')}>Mark identity checked</button>
          <button type="button" className="btn btn-sm btn-outline" disabled={busy} onClick={() => setRejecting(true)}>Reject</button>
        </div>
      )}
      {rejecting && <RejectDialog url={url} onClose={() => setRejecting(false)} onDone={async (message) => { toast.success(message); setRejecting(false); onChanged(); }} />}
    </section>
  );
}

export default function TenantDetail() {
  const { id } = useParams();
  const { org, properties, reloadProperties } = useOutletContext();
  const toast = useToast();
  const url = `/rentals/organizations/${org.id}/tenants/${id}`;
  const { data, error, reload } = useLoad(url);
  const [kept, setKept] = useState(null);
  const [dialog, setDialog] = useState(null);

  // keep showing what we had while a change reloads
  if (data && data !== kept) setKept(data);
  const view = data || (kept?.data.id === id ? kept : null);
  if (error) return <LoadError title="We could not open this tenant" message={error} onRetry={reload} />;
  if (!view) return <PageLoader label="Loading tenant…" />;

  const t = view.data;
  const can = (p) => org.permissions.includes(p);
  const stay = view.stays.find((s) => s.status === 'active');
  const open = view.bookings.find((b) => b.status === 'confirmed');
  const done = async (message) => { toast.success(message); setDialog(null); reload(); reloadProperties(); };
  const shared = { org, onClose: () => setDialog(null), onDone: done };
  const act = (label, kind, extra = {}, tone = 'btn-outline') => <button type="button" className={`btn btn-sm ${tone}`} onClick={() => setDialog({ kind, ...extra })}>{label}</button>;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <div className="row wrap" style={{ gap: 8 }}><h2>{t.name}</h2><span className={`badge ${TENANT_STATUS[t.status][1]}`}>{TENANT_STATUS[t.status][0]}</span></div>
          <p className="muted small">{t.phone}{t.email && ` · ${t.email}`}</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <a className="btn btn-sm btn-outline" href={`tel:${t.phone}`}><Phone /> Call</a>
          {whatsappLink(t.phone) && <a className="btn btn-sm btn-outline" href={whatsappLink(t.phone)} target="_blank" rel="noopener noreferrer"><Whatsapp /> WhatsApp</a>}
          {can('tenant.manage') && <button type="button" className="btn btn-sm btn-outline" onClick={() => setDialog({ kind: 'edit' })}><Edit /> Edit</button>}
          {!open && can('booking.manage') && act('Book a bed', 'book')}
          {!stay && !open && can('tenant.manage') && act('Move in', 'move', {}, 'btn-primary')}
        </div>
      </div>

      {stay && (
        <section className="card card-p stack" aria-label="Current stay">
          <div className="row-between"><h3>Current stay</h3>{stay.expected_move_out && <span className="badge badge-amber">Leaving {dayText(stay.expected_move_out)}</span>}</div>
          <Facts rows={[['Bed', stay.label], ['Since', dayText(stay.start_date)], ['Monthly rent', stay.rent != null && rupees(stay.rent)], ['Deposit', stay.deposit != null && rupees(stay.deposit)],
            ['Agreement', [stay.agreement.reference, stay.agreement.start_date && `${dayText(stay.agreement.start_date)} to ${dayText(stay.agreement.end_date)}`].filter(Boolean).join(' · ')]]} />
          {can('tenant.manage') && (
            <div className="row wrap" style={{ gap: 8 }}>
              {act(stay.expected_move_out ? 'Change notice' : 'Record notice', 'notice')}
              {act('Transfer', 'transfer')}
              {act('Agreement', 'agreement')}
              {act('Move out', 'moveout')}
            </div>
          )}
        </section>
      )}

      {view.bookings.length > 0 && (
        <section className="card card-p stack">
          <h3>Bookings</h3>
          <ul className="rn-history">
            {view.bookings.map((b) => (
              <li key={b.id}>
                <div className="row-between">
                  <span><b>{b.property_name} · Room {b.room_number ?? '—'} · Bed {b.bed_number ?? '—'}</b> <small>from {dayText(b.move_in_date)}{b.token_amount ? ` · token ${rupees(b.token_amount)}` : ''}{b.cancel_reason ? ` · ${b.cancel_reason}` : ''}</small></span>
                  <span className="row" style={{ gap: 6 }}>
                    <span className={`badge ${BOOKING_STATUS[b.status][1]}`}>{BOOKING_STATUS[b.status][0]}</span>
                    {b.status === 'confirmed' && can('tenant.manage') && act('Move in', 'checkin', { booking: b }, 'btn-primary')}
                    {b.status === 'confirmed' && can('booking.manage') && act('Cancel booking', 'cancel', { booking: b })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card card-p stack">
        <h3>Personal details</h3>
        {!contactText(t.emergency) && !Object.values(t.profile || {}).some((v) => (typeof v === 'object' ? contactText(v) : v)) && <p className="small muted">Nothing recorded yet.</p>}
        <Facts rows={[
          ['Emergency contact', contactText(t.emergency)],
          ...(t.profile ? [['Guardian', contactText(t.profile.guardian)], ['Gender', t.profile.gender], ['Date of birth', t.profile.date_of_birth && dayText(t.profile.date_of_birth)],
            ['Occupation', t.profile.occupation], ['Company or college', t.profile.institution], ['Permanent address', t.profile.permanent_address]] : []),
        ]} />
      </section>

      {can('tenant.documents') && <Documents url={url} tenant={t} permissions={org.permissions} onChanged={reload} />}

      <section className="card card-p stack">
        <h3>Stay history</h3>
        {view.stays.length === 0 ? <p className="small muted">No stays yet.</p> : (
          <ul className="rn-history">
            {view.stays.map((s) => (
              <li key={s.id}>
                <b>{s.label}</b>
                <small>{dayText(s.start_date)} to {s.status === 'active' ? 'now' : dayText(s.end_date)}{s.end_reason && ` · ${s.end_reason === 'transferred' ? 'transferred' : 'moved out'}`}{s.end_note && ` · ${s.end_note}`}</small>
              </li>
            ))}
          </ul>
        )}
        {view.other_stays > 0 && <p className="tiny muted">{view.other_stays} stay(s) at properties not assigned to you are not shown.</p>}
        <p className="tiny muted">Rent invoices, payments and the financial ledger are not part of this release.</p>
      </section>

      {view.history.length > 0 && (
        <section className="card card-p stack">
          <h3>Activity</h3>
          <ul className="rn-history">{view.history.map((a) => <li key={a.id}><b>{a.summary}</b><small>{a.actor || 'Removed account'} · {timeText(a.at)}</small></li>)}</ul>
          {t.lead_id && <Link to={`/rentals/leads/${t.lead_id}`}>Original enquiry</Link>}
        </section>
      )}

      {dialog?.kind === 'edit' && <TenantDialog org={org} properties={properties} tenant={t} onClose={shared.onClose} onDone={done} />}
      {['book', 'move'].includes(dialog?.kind) && <AllocateDialog {...shared} properties={properties} tenant={t} mode={dialog.kind} />}
      {dialog?.kind === 'transfer' && <AllocateDialog {...shared} properties={properties} tenant={t} stay={stay} mode="transfer" />}
      {dialog?.kind === 'checkin' && <CheckInDialog {...shared} booking={dialog.booking} />}
      {dialog?.kind === 'cancel' && <CancelBookingDialog {...shared} booking={dialog.booking} />}
      {dialog?.kind === 'notice' && <NoticeDialog {...shared} stay={stay} />}
      {dialog?.kind === 'moveout' && <MoveOutDialog {...shared} stay={stay} />}
      {dialog?.kind === 'agreement' && <AgreementDialog {...shared} stay={stay} />}
    </div>
  );
}
