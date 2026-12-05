import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client.js';
import { Notice } from '../components/ui.jsx';
import { BED_STATUS, SHARING, bedChoices, toNumber } from '../utils/rental.js';
import { dayText } from '../utils/rentalCrm.js';
import { rupees } from '../utils/format.js';
import { Dialog, Input, Select, useForm, useLoad, useSubmit } from './forms.jsx';

/** A delete button that asks once more before doing it. */
function Remove({ what, busy, onConfirm }) {
  const [sure, setSure] = useState(false);
  return (
    <button type="button" className="btn btn-outline rn-danger" disabled={busy} onClick={() => (sure ? onConfirm() : setSure(true))}>
      {sure ? `Yes, remove ${what}` : `Remove ${what}`}
    </button>
  );
}

export function FloorDialog({ base, floor, nextNumber, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ number: String(floor?.number ?? nextNumber), name: floor?.name || '', description: floor?.description || '', status: floor?.status || 'active' });
  const save = () => state.submit(async () => {
    const body = { ...form, number: toNumber(form.number) ?? undefined };
    if (floor) await api.put(`${base}/floors/${floor.id}`, body); else await api.post(`${base}/floors`, body);
    await onDone(floor ? 'Floor saved' : 'Floor added');
  });
  const remove = () => state.submit(async () => { await api.delete(`${base}/floors/${floor.id}`); await onDone('Floor removed'); });
  return (
    <Dialog title={floor ? `Edit ${floor.name}` : 'Add floor'} onClose={onClose} state={state} onSubmit={save} label="Save floor"
            danger={floor && <Remove what="floor" busy={state.busy} onConfirm={remove} />}>
      <div className="rn-two">
        <Input label="Floor number" required type="number" hint="0 is the ground floor" error={state.fields.number} {...bind('number')} />
        <Input label="Name" placeholder="Filled in if left empty" maxLength={60} {...bind('name')} />
      </div>
      <Input label="Description" maxLength={500} {...bind('description')} />
      <Select label="Status" options={[['active', 'Active'], ['inactive', 'Inactive']]} {...bind('status')} />
    </Dialog>
  );
}

const roomBody = (form) => ({
  category: form.category, sharing: form.sharing, ...(form.sharing === 'dormitory' ? { capacity: toNumber(form.capacity) ?? undefined } : {}),
  ac: form.ac === 'true', facilities: form.facilities.split(',').map((x) => x.trim()).filter(Boolean),
  rent: toNumber(form.rent), deposit: toNumber(form.deposit),
});
const roomValues = (room) => ({
  category: room?.category || '', sharing: room?.sharing || 'double', capacity: String(room?.capacity ?? 6), ac: String(room?.ac ?? false),
  facilities: (room?.facilities || []).join(', '), rent: room?.rent ?? '', deposit: room?.deposit ?? '',
});

function RoomFields({ bind, form, fields }) {
  return (
    <>
      <div className="rn-two">
        <Select label="Sharing" required options={SHARING} {...bind('sharing')} />
        {form.sharing === 'dormitory' && <Input label="Beds it holds" required type="number" min={4} max={40} error={fields.capacity} {...bind('capacity')} />}
        <Select label="Air conditioning" options={[['false', 'Non-AC'], ['true', 'AC']]} {...bind('ac')} />
        <Input label="Room category" placeholder="Standard, Deluxe…" maxLength={60} {...bind('category')} />
        <Input label="Monthly rent per bed (₹)" type="number" min={0} error={fields.rent} {...bind('rent')} />
        <Input label="Security deposit per bed (₹)" type="number" min={0} error={fields.deposit} {...bind('deposit')} />
      </div>
      <Input label="Facilities" placeholder="Attached bathroom, Balcony" hint="Separate with commas" {...bind('facilities')} />
    </>
  );
}

export function RoomDialog({ base, floors, floorId, room, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ number: room?.number || '', floor_id: room?.floor_id || floorId, status: room?.status || 'active', ...roomValues(room) });
  const save = () => state.submit(async () => {
    const body = { number: form.number, floor_id: form.floor_id, status: form.status, ...roomBody(form) };
    if (room) await api.put(`${base}/rooms/${room.id}`, body); else await api.post(`${base}/rooms`, body);
    await onDone(room ? 'Room saved' : 'Room added');
  });
  const remove = () => state.submit(async () => { await api.delete(`${base}/rooms/${room.id}`); await onDone('Room removed'); });
  return (
    <Dialog title={room ? `Edit room ${room.number}` : 'Add room'} onClose={onClose} state={state} onSubmit={save} label="Save room"
            danger={room && <Remove what="room and its beds" busy={state.busy} onConfirm={remove} />}>
      <div className="rn-two">
        <Input label="Room number" required maxLength={20} error={state.fields.number} {...bind('number')} />
        <Select label="Floor" required options={floors.map((f) => [f.id, f.name])} {...bind('floor_id')} />
      </div>
      <RoomFields bind={bind} form={form} fields={state.fields} />
      <Select label="Status" options={[['active', 'Active'], ['inactive', 'Inactive']]} {...bind('status')} />
    </Dialog>
  );
}

export function BedsDialog({ base, room, onClose, onDone }) {
  const state = useSubmit();
  const free = room.capacity - room.bed_count;
  const [form, bind] = useForm({ count: String(free) });
  const save = () => state.submit(async () => {
    await api.post(`${base}/rooms/${room.id}/beds`, { count: Number(form.count) });
    await onDone('Beds added');
  });
  return (
    <Dialog title={`Add beds to room ${room.number}`} onClose={onClose} state={state} onSubmit={save} label="Add beds">
      <Input label="Number of beds" required type="number" min={1} max={free} hint={`${free} of ${room.capacity} places are empty. Beds are labelled A, B, C…`} error={state.fields.count} {...bind('count')} />
    </Dialog>
  );
}

/** Who has stayed in this bed. */
function BedHistory({ orgId, bedId }) {
  const [open, setOpen] = useState(false);
  const { data, error } = useLoad(open ? `/rentals/organizations/${orgId}/beds/${bedId}/history` : null);
  if (!open) return <button type="button" className="rn-link" onClick={() => setOpen(true)}>Show who has stayed here</button>;
  if (error) return <p className="small">{error}</p>;
  if (!data) return <p className="small muted">Loading…</p>;
  if (!data.data.length) return <p className="small muted">Nobody has stayed in this bed yet.</p>;
  return <ul className="rn-history">{data.data.map((s) => <li key={s.id}><Link to={`/rentals/tenants/${s.tenant_id}`}>{s.tenant_name}</Link><small>{dayText(s.start_date)} to {s.status === 'active' ? 'now' : dayText(s.end_date)}</small></li>)}</ul>;
}

export function BedDialog({ base, room, bed, permissions, orgId, onAllocate, onClose, onDone }) {
  const state = useSubmit();
  const choices = bedChoices(bed, permissions);
  const edit = permissions.includes('structure.edit');
  const held = choices.length === 0 && ['occupied', 'reserved'].includes(bed.status);
  const [form, bind] = useForm({
    status: bed.status, note: bed.status_note, available_from: bed.available_from || '',
    number: bed.number, category: bed.category, rent: bed.rent ?? '', deposit: bed.deposit ?? '',
  });
  const statusChanged = form.status !== bed.status || form.note !== bed.status_note || form.available_from !== (bed.available_from || '');
  const detailsChanged = edit && (form.number !== bed.number || form.category !== bed.category || String(form.rent) !== String(bed.rent ?? '') || String(form.deposit) !== String(bed.deposit ?? ''));
  const save = () => state.submit(async () => {
    if (detailsChanged) await api.put(`${base}/beds/${bed.id}`, { number: form.number, category: form.category, rent: toNumber(form.rent), deposit: toNumber(form.deposit) });
    if (choices.length && statusChanged) await api.post(`${base}/beds/${bed.id}/status`, { status: form.status, note: form.note, available_from: form.available_from });
    await onDone('Bed saved');
  });
  const remove = () => state.submit(async () => { await api.delete(`${base}/beds/${bed.id}`); await onDone('Bed removed'); });
  const canSave = edit || choices.length > 0;
  return (
    <Dialog title={`Room ${room.number} · Bed ${bed.number}`} onClose={onClose} state={state} onSubmit={canSave ? save : undefined} label="Save bed"
            danger={edit && !held && <Remove what="bed" busy={state.busy} onConfirm={remove} />}>
      <p><span className={`rn-dot rn-${bed.status}`} /> <b>{BED_STATUS[bed.status]}</b>
        {bed.effective_rent !== undefined && bed.effective_rent !== null && <span className="muted"> · {rupees(bed.effective_rent)} a month</span>}
        {bed.available_from && <span className="muted"> · available from {bed.available_from}</span>}</p>
      {bed.occupant && <p className="small">Staying: <Link to={`/rentals/tenants/${bed.occupant.tenant_id}`}>{bed.occupant.name}</Link>{bed.occupant.expected_move_out && ` · leaving ${dayText(bed.occupant.expected_move_out)}`}</p>}
      {bed.reservation && <p className="small">Booked: {permissions.includes('tenant.view') ? <Link to={`/rentals/tenants/${bed.reservation.tenant_id}`}>{bed.reservation.name}</Link> : <b>{bed.reservation.name}</b>} from {dayText(bed.reservation.move_in_date)}</p>}
      {held && <Notice type="info">This bed is released through its booking or move-out.</Notice>}
      {onAllocate && <div><button type="button" className="btn btn-sm btn-dark" onClick={onAllocate}>{permissions.includes('booking.manage') ? 'Book or move someone in' : 'Move someone in'}</button></div>}
      {permissions.includes('tenant.view') && orgId && <BedHistory orgId={orgId} bedId={bed.id} />}
      {choices.length > 0 && (
        <div className="rn-two">
          <Select label="Status" options={choices.map((c) => [c, BED_STATUS[c]])} {...bind('status')} />
          <Input label="Available from" type="date" hint="Optional" error={state.fields.available_from} {...bind('available_from')} />
          <Input label="Note" maxLength={300} {...bind('note')} />
        </div>
      )}
      {!choices.length && bed.status_note && <p className="small">{bed.status_note}</p>}
      {edit && (
        <div className="rn-two">
          <Input label="Bed number" required maxLength={20} error={state.fields.number} {...bind('number')} />
          <Input label="Bed category" maxLength={60} {...bind('category')} />
          <Input label="Own monthly rent (₹)" type="number" min={0} hint="Empty uses the room’s rent" error={state.fields.rent} {...bind('rent')} />
          <Input label="Own deposit (₹)" type="number" min={0} hint="Empty uses the room’s deposit" error={state.fields.deposit} {...bind('deposit')} />
        </div>
      )}
    </Dialog>
  );
}

export function BulkDialog({ base, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ floor_from: '1', floor_to: '3', rooms_per_floor: '4', create_beds: true, ...roomValues() });
  const [preview, setPreview] = useState(null);
  const body = () => ({
    floor_from: toNumber(form.floor_from) ?? undefined, floor_to: toNumber(form.floor_to) ?? undefined,
    rooms_per_floor: toNumber(form.rooms_per_floor) ?? undefined, create_beds: form.create_beds, ...roomBody(form),
  });
  const key = JSON.stringify(form);
  const current = preview?.key === key ? preview.summary : null;
  const nothing = current && !current.floors && !current.rooms;
  const go = () => state.submit(async () => {
    if (!current) {
      const { data } = await api.post(`${base}/bulk`, { ...body(), dry_run: true });
      setPreview({ key, summary: data.summary });
    } else {
      await api.post(`${base}/bulk`, body());
      await onDone(`Added ${current.floors} floor(s), ${current.rooms} room(s), ${current.beds} bed(s)`);
    }
  });
  return (
    <Dialog title="Add floors, rooms and beds together" onClose={onClose} state={state} onSubmit={nothing ? undefined : go} label={current ? 'Create' : 'Preview'}>
      <div className="rn-three">
        <Input label="First floor" required type="number" error={state.fields.floor_from} {...bind('floor_from')} />
        <Input label="Last floor" required type="number" error={state.fields.floor_to} {...bind('floor_to')} />
        <Input label="Rooms on each" required type="number" min={0} max={40} error={state.fields.rooms_per_floor} {...bind('rooms_per_floor')} />
      </div>
      <RoomFields bind={bind} form={form} fields={state.fields} />
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={form.create_beds} onChange={bind('create_beds').onChange} /> Create a bed for every place in each room</label>
      {current && (
        <Notice type={nothing ? 'info' : 'ok'}>
          {nothing ? 'Everything in this range already exists.' : `Will add ${current.floors} floor(s), ${current.rooms} room(s) and ${current.beds} bed(s).`}
          {current.skipped_rooms.length > 0 && ` ${current.skipped_rooms.length} existing room(s) are left as they are.`}
        </Notice>
      )}
    </Dialog>
  );
}
