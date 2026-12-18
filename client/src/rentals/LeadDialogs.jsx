import { useState } from 'react';
import api from '../api/client.js';
import { SHARING, toNumber } from '../utils/rental.js';
import { LEAD_SOURCES, fromLocalInput, localInput, timeText } from '../utils/rentalCrm.js';
import { Area, Dialog, Input, Select, useForm, useLoad, useSubmit } from './forms.jsx';

export function LeadDialog({ org, properties, lead, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind, setForm] = useForm({
    property_id: lead?.property_id || properties[0]?.id || '', name: lead?.name || '', phone: lead?.phone || '', email: lead?.email || '',
    source: lead?.source || 'phone', sharing: lead?.sharing || '', room_category: lead?.room_category || '', budget: lead?.budget ?? '',
    move_in_by: lead?.move_in_by || '', assigned_to: lead?.assigned_to || '', follow_up_at: localInput(lead?.follow_up_at),
  });
  const base = `/rentals/organizations/${org.id}`;
  const team = useLoad(form.property_id ? `${base}/assignees?property=${form.property_id}` : null);
  const save = () => state.submit(async () => {
    const body = { ...form, budget: toNumber(form.budget), follow_up_at: fromLocalInput(form.follow_up_at) };
    // an unchanged property is not re-sent: it may be archived by now
    if (lead && form.property_id === lead.property_id) delete body.property_id;
    // an unchanged follow-up is not re-sent, so the history stays quiet
    if (lead && form.follow_up_at === localInput(lead.follow_up_at)) delete body.follow_up_at;
    const { data } = lead ? await api.put(`${base}/leads/${lead.id}`, body) : await api.post(`${base}/leads`, body);
    await onDone(lead ? 'Enquiry saved' : 'Enquiry added', data.data);
  });
  return (
    <Dialog title={lead ? `Edit enquiry: ${lead.name}` : 'New enquiry'} onClose={onClose} state={state} onSubmit={save} label={lead ? 'Save' : 'Add enquiry'}>
      <Select label="Interested in" required error={state.fields.property_id} value={form.property_id} onChange={(e) => setForm((f) => ({ ...f, property_id: e.target.value, assigned_to: '' }))} options={[...(lead && !properties.some((p) => p.id === lead.property_id) ? [[lead.property_id, `${lead.property_name} (archived)`]] : []), ...properties.map((p) => [p.id, p.name])]} />
      <div className="rn-two">
        <Input label="Name" required maxLength={120} error={state.fields.name} {...bind('name')} />
        <Input label="Phone" required type="tel" error={state.fields.phone} {...bind('phone')} />
        <Input label="Email" type="email" error={state.fields.email} {...bind('email')} />
        <Select label="Source" options={LEAD_SOURCES} {...bind('source')} />
        <Select label="Sharing wanted" options={[['', 'Any'], ...SHARING]} {...bind('sharing')} />
        <Input label="Room category wanted" maxLength={60} {...bind('room_category')} />
        <Input label="Monthly budget (₹)" type="number" min={0} error={state.fields.budget} {...bind('budget')} />
        <Input label="Wants to move in by" type="date" {...bind('move_in_by')} />
        <Select label="Assigned to" error={state.fields.assigned_to} {...bind('assigned_to')} options={[['', 'Nobody yet'], ...(team.data?.data || []).map((a) => [a.id, a.name])]} />
        <Input label="Next follow-up" type="datetime-local" {...bind('follow_up_at')} />
      </div>
    </Dialog>
  );
}

export function LostDialog({ org, lead, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ reason: '' });
  const save = () => state.submit(async () => {
    await api.post(`/rentals/organizations/${org.id}/leads/${lead.id}/stage`, { stage: 'lost', reason: form.reason });
    await onDone('Marked as lost');
  });
  return (
    <Dialog title={`Lost: ${lead.name}`} onClose={onClose} state={state} onSubmit={save} label="Mark lost">
      <Input label="Why was it lost?" required maxLength={300} placeholder="Too far, budget, chose another place…" {...bind('reason')} />
    </Dialog>
  );
}

export function VisitDialog({ org, lead, visit, onClose, onDone }) {
  const state = useSubmit();
  const closing = visit?.mode === 'complete';
  const [form, bind] = useForm({ scheduled_at: localInput(visit?.scheduled_at), notes: visit?.notes || '', outcome: '' });
  const base = `/rentals/organizations/${org.id}`;
  const save = () => state.submit(async () => {
    if (!visit) await api.post(`${base}/leads/${lead.id}/visits`, { scheduled_at: fromLocalInput(form.scheduled_at) || 'x', notes: form.notes });
    else if (closing) await api.put(`${base}/visits/${visit.id}`, { status: 'completed', outcome: form.outcome });
    else await api.put(`${base}/visits/${visit.id}`, { scheduled_at: fromLocalInput(form.scheduled_at), notes: form.notes });
    await onDone(!visit ? 'Visit scheduled' : closing ? 'Visit completed' : 'Visit updated');
  });
  return (
    <Dialog title={!visit ? 'Schedule a property visit' : closing ? 'How did the visit go?' : 'Reschedule visit'} onClose={onClose} state={state} onSubmit={save} label={closing ? 'Mark completed' : 'Save visit'}>
      {closing ? <><p className="small muted">Scheduled for {timeText(visit.scheduled_at)}</p><Area label="Outcome" maxLength={500} {...bind('outcome')} /></> : (
        <>
          <Input label="Date and time" required type="datetime-local" error={state.fields.scheduled_at} {...bind('scheduled_at')} />
          <Area label="Notes" maxLength={500} {...bind('notes')} />
        </>
      )}
    </Dialog>
  );
}

export function ImportDialog({ org, properties, onClose, onDone }) {
  const state = useSubmit();
  const linked = properties.filter((p) => p.listing_id);
  const [property, setProperty] = useState(linked[0]?.id || '');
  const [picked, setPicked] = useState([]);
  const url = property ? `/rentals/organizations/${org.id}/properties/${property}/listing-enquiries` : null;
  const { data, error } = useLoad(url);
  const save = () => state.submit(async () => {
    const { data: result } = await api.post(url, { ids: picked });
    await onDone(`${result.imported} imported${result.skipped ? `, ${result.skipped} already open` : ''}`);
  });
  const rows = data?.data || [];
  return (
    <Dialog title="Import listing enquiries" onClose={onClose} state={state} onSubmit={rows.length ? save : undefined} label={`Import ${picked.length || ''}`.trim()}>
      {!linked.length ? <p className="small">None of your properties was started from a listing, so there is nothing to import.</p> : (
        <>
          <p className="small muted">Enquiries that arrived on the property’s public listing. They stay there too.</p>
          <Select label="Property" value={property} onChange={(e) => { setProperty(e.target.value); setPicked([]); }} options={linked.map((p) => [p.id, p.name])} />
          {error && <p className="small">{error}</p>}
          {!data && !error ? <p className="small muted">Loading…</p> : !rows.length ? <p className="small muted">No new enquiries on this listing.</p> : (
            <fieldset className="rn-pick">
              <legend>Enquiries</legend>
              <label><input type="checkbox" checked={picked.length === rows.length} onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])} /> Select all</label>
              {rows.map((r) => (
                <label key={r.id}><input type="checkbox" checked={picked.includes(r.id)} onChange={() => setPicked((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id]))} /> {r.name} · {r.phone}</label>
              ))}
            </fieldset>
          )}
        </>
      )}
    </Dialog>
  );
}
