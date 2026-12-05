// Acting on a booking or a current stay: check in, cancel, notice, move out.
import api from '../api/client.js';
import { dayText, todayText } from '../utils/rentalCrm.js';
import { AgreementFields, agreementBody } from './AllocateDialog.jsx';
import { Area, Dialog, Input, useForm, useSubmit } from './forms.jsx';

export function CheckInDialog({ org, booking, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ date: todayText(), reference: '', agreement_start: '', agreement_end: '' });
  const save = () => state.submit(async () => {
    await api.post(`/rentals/organizations/${org.id}/bookings/${booking.id}/check-in`, { date: form.date, agreement: agreementBody(form) });
    await onDone('Moved in');
  });
  return (
    <Dialog title={`Move in ${booking.tenant_name}`} onClose={onClose} state={state} onSubmit={save} label="Move in">
      <p className="small muted">{booking.property_name} · Room {booking.room_number} · Bed {booking.bed_number} · booked for {dayText(booking.move_in_date)}</p>
      <Input label="Move-in date" required type="date" max={todayText()} error={state.fields.date} {...bind('date')} />
      <AgreementFields bind={bind} fields={state.fields} />
    </Dialog>
  );
}

export function CancelBookingDialog({ org, booking, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ reason: '' });
  const save = () => state.submit(async () => {
    await api.post(`/rentals/organizations/${org.id}/bookings/${booking.id}/cancel`, form);
    await onDone('Booking cancelled');
  });
  return (
    <Dialog title={`Cancel ${booking.tenant_name}’s booking?`} onClose={onClose} state={state} onSubmit={save} label="Cancel booking">
      <p className="small muted">The bed is released. Any token you collected must be settled by you; the portal does not refund money.</p>
      <Input label="Reason" required maxLength={300} error={state.fields.reason} {...bind('reason')} />
    </Dialog>
  );
}

export function NoticeDialog({ org, stay, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ expected_move_out: stay.expected_move_out || '' });
  const url = `/rentals/organizations/${org.id}/stays/${stay.id}/notice`;
  const save = () => state.submit(async () => { await api.post(url, form); await onDone('Notice recorded'); });
  const withdraw = () => state.submit(async () => { await api.delete(url); await onDone('Notice withdrawn'); });
  return (
    <Dialog title="Notice to leave" onClose={onClose} state={state} onSubmit={save} label="Save notice"
            danger={stay.expected_move_out && <button type="button" className="btn btn-outline rn-danger" disabled={state.busy} onClick={withdraw}>Withdraw notice</button>}>
      <p className="small muted">{stay.label}. The bed can then be booked from this date.</p>
      <Input label="Expected move-out date" required type="date" min={todayText()} error={state.fields.expected_move_out} {...bind('expected_move_out')} />
    </Dialog>
  );
}

export function MoveOutDialog({ org, stay, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ date: todayText(), note: '' });
  const save = () => state.submit(async () => {
    await api.post(`/rentals/organizations/${org.id}/stays/${stay.id}/move-out`, form);
    await onDone('Moved out');
  });
  return (
    <Dialog title="Move out" onClose={onClose} state={state} onSubmit={save} label="Confirm move-out">
      <p className="small muted">{stay.label}. This ends the stay and frees the bed. Dues and the deposit refund are not calculated here; settle them separately.</p>
      <Input label="Move-out date" required type="date" min={stay.start_date} max={todayText()} error={state.fields.date} {...bind('date')} />
      <Area label="Note" placeholder="Condition of the room, keys returned, deposit settled…" maxLength={500} {...bind('note')} />
    </Dialog>
  );
}

export function AgreementDialog({ org, stay, onClose, onDone }) {
  const state = useSubmit();
  const [form, bind] = useForm({ reference: stay.agreement.reference, agreement_start: stay.agreement.start_date || '', agreement_end: stay.agreement.end_date || '' });
  const save = () => state.submit(async () => {
    await api.put(`/rentals/organizations/${org.id}/stays/${stay.id}/agreement`, agreementBody(form));
    await onDone('Agreement saved');
  });
  return (
    <Dialog title="Rental agreement record" onClose={onClose} state={state} onSubmit={save} label="Save">
      <AgreementFields bind={bind} fields={state.fields} />
      <p className="tiny muted">Upload the signed copy under the tenant’s documents.</p>
    </Dialog>
  );
}
