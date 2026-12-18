// Putting a tenant in a bed: book it, move in, or transfer.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client.js';
import { Notice } from '../components/ui.jsx';
import { rupees } from '../utils/format.js';
import { toNumber } from '../utils/rental.js';
import { dayText, todayText } from '../utils/rentalCrm.js';
import { Area, Dialog, Input, Select, useForm, useLoad, useSubmit } from './forms.jsx';

const TITLES = { book: 'Book a bed', move: 'Move in', transfer: 'Transfer to another bed' };
const SUBMIT = { book: 'Confirm booking', move: 'Move in', transfer: 'Transfer' };

export function AgreementFields({ bind, fields }) {
  return (
    <div className="rn-three">
      <Input label="Agreement reference" maxLength={80} {...bind('reference')} />
      <Input label="Agreement starts" type="date" {...bind('agreement_start')} />
      <Input label="Agreement ends" type="date" error={fields['agreement.end_date'] || fields.end_date} {...bind('agreement_end')} />
    </div>
  );
}
export const agreementBody = (f) => ({ reference: f.reference, start_date: f.agreement_start, end_date: f.agreement_end });

/**
 * `tenant` fixes who; otherwise one is chosen here. `preset` fixes the property
 * (and bed) when the dialog is opened from the room board.
 */
export default function AllocateDialog({ org, properties, mode: initialMode, tenant, stay, leadId, preset, onClose, onDone }) {
  const state = useSubmit();
  const money = org.permissions.includes('pricing.view');
  const [mode, setMode] = useState(initialMode);
  const active = properties.filter((p) => p.status === 'active');
  const [form, bind, setForm] = useForm({
    tenant_id: tenant?.id || '', property: preset?.propertyId || (active.some((p) => p.id === stay?.property_id) ? stay.property_id : active.find((p) => tenant?.property_ids?.includes(p.id))?.id || active[0]?.id || ''),
    bed_id: preset?.bedId || '', date: preset?.from || todayText(), rent: '', deposit: '', token_amount: '', token_note: '', note: '',
    reference: '', agreement_start: '', agreement_end: '',
  });
  const booking = mode === 'book';
  const base = `/rentals/organizations/${org.id}`;
  const vacancies = useLoad(form.property ? `${base}/vacancies?property=${form.property}&for=${booking ? 'booking' : 'move'}${booking && form.date ? `&date=${form.date}` : ''}` : null);
  const people = useLoad(tenant ? null : `${base}/tenants?limit=60`);
  const beds = vacancies.data?.data || [];
  const chosen = beds.find((b) => b.id === form.bed_id);

  const label = (b) => [`${b.floor} · Room ${b.room} · Bed ${b.bed}`, b.ac ? 'AC' : null, b.rent ? rupees(b.rent) : null, b.free_from ? `free from ${dayText(b.free_from)}` : null].filter(Boolean).join(' · ');
  const terms = () => (money ? { rent: toNumber(form.rent) ?? undefined, deposit: toNumber(form.deposit) ?? undefined } : {});

  const save = () => state.submit(async () => {
    const who = form.tenant_id;
    if (mode === 'book') {
      await api.post(`${base}/bookings`, {
        tenant_id: who, bed_id: form.bed_id, move_in_date: form.date, ...(leadId ? { lead_id: leadId } : {}), ...terms(),
        ...(money ? { token_amount: toNumber(form.token_amount) ?? undefined, token_note: form.token_note || undefined } : {}),
      });
      await onDone('Bed booked');
    } else if (mode === 'move') {
      await api.post(`${base}/tenants/${who}/move-in`, { bed_id: form.bed_id, date: form.date, agreement: agreementBody(form), ...terms() });
      await onDone('Moved in');
    } else {
      await api.post(`${base}/stays/${stay.id}/transfer`, { bed_id: form.bed_id, date: form.date, note: form.note, ...terms() });
      await onDone('Transferred');
    }
  });

  return (
    <Dialog title={TITLES[mode]} onClose={onClose} state={state} onSubmit={save} label={SUBMIT[mode]}>
      {preset?.bedId && !preset.from && org.permissions.includes('booking.manage') && org.permissions.includes('tenant.manage') && (
        <div className="rn-tabs" role="tablist">
          {[['book', 'Book for later'], ['move', 'Move in today']].map(([k, t]) => <button type="button" role="tab" key={k} aria-selected={mode === k} onClick={() => setMode(k)}>{t}</button>)}
        </div>
      )}
      {tenant ? <p><b>{tenant.name}</b>{stay && <span className="muted"> · now in {stay.label}</span>}</p> : (
        <>
          <Select label="Tenant" required error={state.fields.tenant_id} {...bind('tenant_id')}
                  options={[['', people.data ? 'Choose a tenant' : 'Loading…'], ...(people.data?.data || []).map((t) => [t.id, `${t.name} · ${t.phone}`])]} />
          <p className="tiny muted">Not listed? <Link to="/rentals/tenants">Register the tenant first</Link>.{people.data?.pagination.total > 60 && ' Only the first 60 are shown; open the tenant’s page for others.'}</p>
        </>
      )}
      <div className="rn-two">
        <Select label="Property" required disabled={!!preset} value={form.property} onChange={(e) => setForm((f) => ({ ...f, property: e.target.value, bed_id: '' }))}
                options={active.length ? active.map((p) => [p.id, p.name]) : [['', 'No active property']]} />
        <Input label={booking ? 'Move-in date' : mode === 'transfer' ? 'Transfer date' : 'Move-in date'} required type="date"
               min={booking ? preset?.from || todayText() : undefined} max={booking ? undefined : todayText()} error={state.fields.move_in_date || state.fields.date} {...bind('date')} />
      </div>
      <Select label="Bed" required error={state.fields.bed_id} {...bind('bed_id')}
              options={[['', !form.property ? 'No active property' : vacancies.error ? 'Beds could not be loaded' : !vacancies.data ? 'Loading…' : beds.length ? 'Choose a bed' : 'No bed is free'], ...beds.map((b) => [b.id, label(b)])]} />
      {vacancies.error && <Notice type="err">{vacancies.error}</Notice>}
      {money && (
        <div className="rn-two">
          <Input label="Monthly rent (₹)" type="number" min={0} placeholder={chosen?.rent ?? ''} hint="Empty uses the bed’s rent" error={state.fields.rent} {...bind('rent')} />
          <Input label="Security deposit (₹)" type="number" min={0} placeholder={mode === 'transfer' ? stay.deposit ?? '' : chosen?.deposit ?? ''} hint={mode === 'transfer' ? 'Empty keeps the current deposit' : 'Empty uses the bed’s deposit'} error={state.fields.deposit} {...bind('deposit')} />
        </div>
      )}
      {booking && money && (
        <>
          <div className="rn-two">
            <Input label="Token amount received (₹)" type="number" min={0} error={state.fields.token_amount} {...bind('token_amount')} />
            <Input label="Token note" placeholder="Cash, UPI reference…" maxLength={200} {...bind('token_note')} />
          </div>
          <p className="tiny muted">This records what you say you received. The portal does not take or verify payments.</p>
        </>
      )}
      {mode === 'move' && <AgreementFields bind={bind} fields={state.fields} />}
      {mode === 'transfer' && <Area label="Reason or note" maxLength={500} {...bind('note')} />}
    </Dialog>
  );
}
