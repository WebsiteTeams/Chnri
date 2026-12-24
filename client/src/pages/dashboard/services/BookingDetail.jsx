import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Field, LoadError, Modal, Notice, PageLoader, Stars } from '../../../components/ui.jsx';
import { Phone } from '../../../components/Icons.jsx';
import {
  ACTION_LABEL, PAY_METHODS, dayLabel, needsReason, nextActions, paymentLabel, rupeeText, slotLabel, statusLabel,
} from '../../../utils/homeServices.js';
import { shortDate } from '../../../utils/format.js';

const BACK = { customer: '/dashboard/my-bookings', provider: '/dashboard/provider/bookings', admin: '/dashboard/admin/service-bookings' };
const when = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** One booking: progress, money and the actions each side may take. side = customer | provider | admin */
export default function BookingDetail({ side }) {
  const { id } = useParams();
  const toast = useToast();
  const [b, setB] = useState(null);
  const [pay, setPay] = useState(null);
  const [failed, setFailed] = useState('');
  const [modal, setModal] = useState(null); // { kind, action? }
  const [form, setForm] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setFailed('');
    return Promise.all([
      api.get(`/service-bookings/${id}`).then((r) => r.data.data),
      api.get(`/service-bookings/${id}/payments`).then((r) => r.data).catch(() => null),
    ]).then(([booking, payments]) => { setB(booking); setPay(payments); }).catch((e) => setFailed(errMsg(e)));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const open = (kind, action) => { setModal({ kind, action }); setForm({ rating: 5, method: 'cash' }); setErr(''); };
  const close = () => setModal(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function run(call, done) {
    setBusy(true); setErr('');
    try { await call(); toast.success(done); close(); await load(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }

  const submit = (e) => {
    e.preventDefault();
    const { kind, action } = modal;
    if (kind === 'action') {
      const body = {};
      if (needsReason(action)) body.reason = form.reason;
      if (action === 'assign') body.technician = { name: form.tech_name, phone: form.tech_phone || undefined };
      return run(() => api.post(`/service-bookings/${id}/${action}`, body), `${ACTION_LABEL[action]}: done`);
    }
    if (kind === 'payment') return run(() => api.post(`/service-bookings/${id}/payments`, { amount: Number(form.amount), method: form.method, reference: form.reference || undefined, note: form.note || undefined }), 'Payment recorded');
    if (kind === 'refund') return run(() => api.post(`/service-bookings/${id}/refund`, { amount: Number(form.amount), method: form.method, reason: form.reason }), 'Refund recorded');
    if (kind === 'dispute') return run(() => api.post(`/service-bookings/${id}/dispute`, { reason: form.reason }), 'Dispute raised. Support will look into it.');
    if (kind === 'resolve') return run(() => api.post(`/service-bookings/${id}/resolve-dispute`, { resolution: form.reason }), 'Dispute resolved');
    if (kind === 'review') return run(() => api.post(`/service-bookings/${id}/review`, { rating: Number(form.rating), title: form.title || undefined, comment: form.comment || undefined }), 'Thank you for your review');
    return null;
  };

  if (failed) return <LoadError message={failed} onRetry={load} />;
  if (!b) return <PageLoader />;

  const [label, cls] = statusLabel(b.status);
  const actions = side === 'customer' ? nextActions(b.status, 'customer') : nextActions(b.status, 'provider');
  const owing = Math.max(0, b.totals.total - b.payment.paid);
  const canRecord = side !== 'customer' && ['accepted', 'assigned', 'in_progress', 'completed'].includes(b.status) && owing > 0;
  const canRefund = side === 'admin' && b.payment.paid > b.payment.refunded;
  const canDispute = side === 'customer' && ['completed', 'cancelled'].includes(b.status) && !b.dispute;
  const canReview = side === 'customer' && b.status === 'completed' && !b.reviewed;
  const who = side === 'customer' ? b.business?.name : `${b.customer?.name} · ${b.customer?.phone}`;

  const titles = { payment: 'Record a payment', refund: 'Record a refund', dispute: 'Raise a dispute', resolve: 'Resolve the dispute', review: 'Review this service' };
  const modalTitle = modal && (modal.kind === 'action' ? ACTION_LABEL[modal.action] : titles[modal.kind]);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <Link to={BACK[side]} className="small muted">← All bookings</Link>
          <h2 className="mt-1">{b.booking_no}</h2>
          <p className="muted small">{who}</p>
        </div>
        <div className="row" style={{ gap: 8 }}><span className={`badge ${cls}`}>{label}</span><span className="badge badge-outline">{paymentLabel(b.payment.status)}</span></div>
      </div>

      {b.dispute && <Notice type={b.dispute.status === 'open' ? 'err' : 'info'}><b>Dispute {b.dispute.status}.</b> {b.dispute.reason}{b.dispute.resolution && <><br /><b>Outcome:</b> {b.dispute.resolution}</>}</Notice>}
      {b.rejection_reason && <Notice type="err">Declined: {b.rejection_reason}</Notice>}
      {b.cancellation && <Notice type="info">Cancelled by {b.cancellation.by}{b.cancellation.reason ? `: ${b.cancellation.reason}` : ''}</Notice>}

      <div className="hs-detail">
        <div className="stack" style={{ gap: 16 }}>
          <section className="card card-p">
            <h3>Services</h3>
            <div className="mt-2">
              {b.items.map((i) => (
                <div key={i.title} className="hs-line"><span>{i.title}{i.qty > 1 ? ` × ${i.qty} ${i.unit_label || ''}` : ''}</span><b>{rupeeText(i.line_total)}</b></div>
              ))}
              <div className="hs-line total"><span>Total</span><b>{rupeeText(b.totals.total)}</b></div>
            </div>
          </section>

          <section className="card card-p">
            <h3>Visit</h3>
            <p className="mt-2"><b>{dayLabel(b.schedule.date)}</b> · {slotLabel(b.schedule)}</p>
            <p className="small mt-1">{b.address.name}, {b.address.phone}<br />{b.address.line1}{b.address.locality ? `, ${b.address.locality}` : ''}<br />{b.address.city} {b.address.pincode}</p>
            {b.notes && <p className="small muted mt-1">Note: {b.notes}</p>}
            {b.technician && <p className="small mt-2"><b>Technician:</b> {b.technician.name}{b.technician.phone ? ` · ${b.technician.phone}` : ''}</p>}
            {side === 'customer' && b.provider?.phone && <a className="btn btn-outline btn-sm mt-2" href={`tel:${b.provider.phone}`}><Phone /> Call provider</a>}
            {side !== 'customer' && b.customer?.phone && <a className="btn btn-outline btn-sm mt-2" href={`tel:${b.customer.phone}`}><Phone /> Call customer</a>}
          </section>

          <section className="card card-p">
            <h3>Progress</h3>
            <div className="pf-timeline mt-2">
              {b.history.map((h, i) => (
                <div key={i} className="pf-tl"><h4>{statusLabel(h.to)[0]}</h4><div className="when">{when(h.at)} · {h.role}</div>{h.note && <p>{h.note}</p>}</div>
              ))}
            </div>
          </section>
        </div>

        <aside className="stack" style={{ gap: 16 }}>
          <section className="card card-p">
            <h3>What next</h3>
            <div className="stack mt-2" style={{ gap: 8 }}>
              {actions.map((a) => <button key={a} className={`btn btn-sm ${a === 'cancel' || a === 'reject' ? 'btn-outline' : 'btn-primary'}`} onClick={() => open('action', a)}>{ACTION_LABEL[a]}</button>)}
              {canRecord && <button className="btn btn-sm btn-outline" onClick={() => open('payment')}>Record payment received</button>}
              {canReview && <button className="btn btn-sm btn-primary" onClick={() => open('review')}>Write a review</button>}
              {canDispute && <button className="btn btn-sm btn-outline" onClick={() => open('dispute')}>Raise a dispute</button>}
              {canRefund && <button className="btn btn-sm btn-outline" onClick={() => open('refund')}>Record a refund</button>}
              {side === 'admin' && b.dispute?.status === 'open' && <button className="btn btn-sm btn-primary" onClick={() => open('resolve')}>Resolve dispute</button>}
              {b.reviewed && side === 'customer' && <p className="small muted">You reviewed this booking.</p>}
              {!actions.length && !canRecord && !canReview && !canDispute && !canRefund && !(side === 'admin' && b.dispute?.status === 'open') && <p className="small muted">Nothing to do right now.</p>}
            </div>
          </section>

          <section className="card card-p">
            <h3>Payment</h3>
            <div className="hs-line mt-2"><span>Total</span><b>{rupeeText(b.totals.total)}</b></div>
            <div className="hs-line"><span>Paid</span><b>{rupeeText(b.payment.paid)}</b></div>
            {b.payment.refunded > 0 && <div className="hs-line"><span>Refunded</span><b>{rupeeText(b.payment.refunded)}</b></div>}
            <div className="hs-line total"><span>Balance</span><b>{rupeeText(owing)}</b></div>
            <p className="tiny muted mt-2">Pay the provider after the service{side === 'provider' ? '. Record what you collect here.' : '.'}</p>
            {pay?.data?.length > 0 && (
              <div className="mt-2">{pay.data.map((p) => <div key={p.id} className="tiny muted hs-line"><span>{p.kind === 'refund' ? 'Refund' : 'Payment'} · {p.method} · {shortDate(p.created_at)}</span><b>{p.kind === 'refund' ? '−' : ''}{rupeeText(p.amount)}</b></div>)}</div>
            )}
          </section>
          {side === 'customer' && b.business?.slug && <Link to={`/services/home/${b.business.slug}`} className="btn btn-ghost btn-sm">View provider</Link>}
        </aside>
      </div>

      {modal && (
        <Modal title={modalTitle} onClose={close}
          footer={<><button type="button" className="btn btn-ghost" onClick={close}>Close</button><button className="btn btn-primary" form="hs-action" disabled={busy}>{busy ? <span className="spinner" /> : 'Confirm'}</button></>}>
          <form id="hs-action" className="stack" onSubmit={submit}>
            {err && <Notice type="err">{err}</Notice>}
            {modal.kind === 'action' && needsReason(modal.action) && <Field label="Reason" required><textarea className="textarea" rows={3} maxLength={500} value={form.reason || ''} onChange={set('reason')} /></Field>}
            {modal.kind === 'action' && modal.action === 'assign' && (<>
              <Field label="Technician name" required><input className="input" value={form.tech_name || ''} onChange={set('tech_name')} /></Field>
              <Field label="Technician phone"><input className="input" value={form.tech_phone || ''} onChange={set('tech_phone')} /></Field>
            </>)}
            {modal.kind === 'action' && !needsReason(modal.action) && modal.action !== 'assign' && <p>{ACTION_LABEL[modal.action]} for {b.booking_no}?</p>}
            {(modal.kind === 'payment' || modal.kind === 'refund') && (<>
              <Field label="Amount (₹)" required hint={modal.kind === 'payment' ? `Balance ${rupeeText(owing)}` : `Paid so far ${rupeeText(b.payment.paid - b.payment.refunded)}`}><input className="input" type="number" min="1" step="0.01" value={form.amount || ''} onChange={set('amount')} /></Field>
              <Field label="Method"><select className="select" value={form.method} onChange={set('method')}>{PAY_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
              {modal.kind === 'payment' ? <Field label="Reference (optional)"><input className="input" maxLength={80} value={form.reference || ''} onChange={set('reference')} /></Field>
                : <Field label="Reason" required><input className="input" maxLength={300} value={form.reason || ''} onChange={set('reason')} /></Field>}
            </>)}
            {(modal.kind === 'dispute' || modal.kind === 'resolve') && <Field label={modal.kind === 'dispute' ? 'What went wrong?' : 'Outcome'} required hint={modal.kind === 'dispute' ? 'At least 10 characters. You have 7 days after completion or cancellation.' : undefined}><textarea className="textarea" rows={4} maxLength={1000} value={form.reason || ''} onChange={set('reason')} /></Field>}
            {modal.kind === 'review' && (<>
              <Field label="Rating"><select className="select" value={form.rating} onChange={set('rating')}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n === 1 ? '' : 's'}</option>)}</select></Field>
              <div><Stars value={Number(form.rating)} /></div>
              <Field label="Headline"><input className="input" maxLength={100} value={form.title || ''} onChange={set('title')} /></Field>
              <Field label="Your experience"><textarea className="textarea" rows={4} maxLength={1500} value={form.comment || ''} onChange={set('comment')} /></Field>
            </>)}
          </form>
        </Modal>
      )}
    </div>
  );
}
