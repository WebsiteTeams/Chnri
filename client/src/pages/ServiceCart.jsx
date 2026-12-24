import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { errMsg, errFields } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Crumbs, Empty, Field, LoadError, Notice, PageLoader } from '../components/ui.jsx';
import { Trash, Wrench } from '../components/Icons.jsx';
import { addressErrors, coversAddress, dayLabel, rupeeText, slotLabel, upcomingDates } from '../utils/homeServices.js';
import { CITIES } from '../utils/format.js';

/** /services/cart — the cart and the booking form in one page. Pay after service is the only mode for now. */
export default function ServiceCart() {
  const { user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [cart, setCart] = useState(null);
  const [business, setBusiness] = useState(null);
  const [failed, setFailed] = useState('');
  const [addr, setAddr] = useState({ name: user?.name || '', phone: user?.phone || '', line1: '', locality: '', city: '', pincode: '' });
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState(null);
  const [slot, setSlot] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dates = upcomingDates(14);

  const load = useCallback(() => {
    setFailed('');
    return api.get('/home-services/cart').then(({ data }) => setCart(data.data)).catch((e) => setFailed(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  const slug = cart?.business?.slug;
  useEffect(() => {
    if (!slug) return;
    api.get(`/home-services/businesses/${slug}`).then(({ data }) => setBusiness(data.data)).catch(() => {});
  }, [slug]);

  useEffect(() => {
    if (!slug || !date) { setSlots(null); return undefined; }
    let live = true;
    setSlots(null); setSlot('');
    api.get(`/home-services/businesses/${slug}/slots`, { params: { date } })
      .then(({ data }) => { if (live) setSlots(data.data); })
      .catch((e) => { if (live) { setSlots({ slots: [], error: errMsg(e) }); } });
    return () => { live = false; };
  }, [slug, date]);

  async function setQty(item, qty) {
    try { const { data } = await api.put('/home-services/cart/items', { service_id: item.service_id, qty }); setCart(data.data); } catch (e) { toast.error(errMsg(e)); }
  }
  async function remove(item) {
    try { const { data } = await api.delete(`/home-services/cart/items/${item.service_id}`); setCart(data.data); } catch (e) { toast.error(errMsg(e)); }
  }

  const set = (k) => (e) => setAddr((a) => ({ ...a, [k]: e.target.value }));
  const outside = business && addr.city && addr.pincode.length === 6 && !coversAddress(business.service_areas, addr);

  async function submit(e) {
    e.preventDefault();
    const local = addressErrors(addr);
    if (!date) local.date = 'Choose a date';
    if (!slot) local.slot = 'Choose a time slot';
    setErrors(local); setError('');
    if (Object.keys(local).length) { setError('Please complete the highlighted details.'); return; }
    setBusy(true);
    try {
      const { data } = await api.post('/service-bookings', { address: { ...addr, locality: addr.locality || undefined }, date, slot_start: slot, notes: notes || undefined, payment_mode: 'pay_after_service' });
      toast.success('Booking requested. The provider will confirm shortly.');
      nav(`/dashboard/my-bookings/${data.data.id}`, { replace: true });
    } catch (err) {
      setError(errMsg(err)); setErrors((cur) => ({ ...cur, ...errFields(err) }));
      if (err.response?.status === 409) { api.get(`/home-services/businesses/${slug}/slots`, { params: { date } }).then(({ data }) => setSlots(data.data)).catch(() => {}); setSlot(''); }
    } finally { setBusy(false); }
  }

  if (failed) return <div className="container section"><LoadError message={failed} onRetry={load} /></div>;
  if (!cart) return <PageLoader />;

  const items = cart.items.filter((i) => !i.unavailable);
  if (!items.length) {
    return (
      <div className="container section">
        <Empty icon={Wrench} title="Your cart is empty" action={<Link className="btn btn-primary" to="/services/home">Browse home services</Link>}>Add a service from a provider to book it.</Empty>
      </div>
    );
  }

  return (
    <div className="svc">
      <div className="pagehead"><div className="container">
        <Crumbs items={[{ to: '/services/home', label: 'Home Services' }, { label: 'Book' }]} />
        <h1>Book your service</h1>
      </div></div>
      <form className="container hs-checkout" onSubmit={submit} noValidate>
        <div className="stack" style={{ gap: 18 }}>
          {cart.issues.length > 0 && <Notice type="err">{cart.issues.join('. ')}. Remove the affected items to continue.</Notice>}

          <section className="card card-p">
            <h3>1. Where should they come?</h3>
            <div className="hs-grid2 mt-2">
              <Field label="Name" required error={errors.name}><input className="input" value={addr.name} onChange={set('name')} /></Field>
              <Field label="Mobile" required error={errors.phone}><input className="input" inputMode="numeric" maxLength={10} value={addr.phone} onChange={set('phone')} /></Field>
              <div className="full"><Field label="Address" required error={errors.line1}><input className="input" value={addr.line1} onChange={set('line1')} placeholder="House / flat, street" /></Field></div>
              <Field label="Locality" error={errors.locality}><input className="input" value={addr.locality} onChange={set('locality')} /></Field>
              <Field label="City" required error={errors.city}>
                <input className="input" list="hs-cities" value={addr.city} onChange={set('city')} />
                <datalist id="hs-cities">{CITIES.map((c) => <option key={c} value={c} />)}</datalist>
              </Field>
              <Field label="Pincode" required error={errors.pincode}><input className="input" inputMode="numeric" maxLength={6} value={addr.pincode} onChange={(e) => setAddr((a) => ({ ...a, pincode: e.target.value.replace(/\D/g, '') }))} /></Field>
            </div>
            {outside && <Notice type="err">{business.business_name} does not list this area. Check the city and pincode, or choose another provider.</Notice>}
          </section>

          <section className="card card-p">
            <h3>2. When?</h3>
            {errors.date && <p className="small" style={{ color: 'var(--red, #c0392b)' }}>{errors.date}</p>}
            <div className="hs-dates mt-2">
              {dates.map((d) => (
                <button type="button" key={d.value} className={`hs-date ${date === d.value ? 'on' : ''}`} onClick={() => setDate(d.value)}>
                  <span className="tiny">{d.day}</span><b>{d.date}</b><span className="tiny">{d.month}</span>
                </button>
              ))}
            </div>
            {date && (
              <div className="mt-3">
                <div className="small muted mb-1">{dayLabel(date)}</div>
                {!slots ? <span className="spinner" />
                  : slots.error ? <Notice type="err">{slots.error}</Notice>
                  : !slots.accepting_bookings ? <Notice type="info">This provider is not taking bookings right now.</Notice>
                  : slots.slots.length === 0 ? <p className="small muted">No slots on this day. Try another date.</p>
                  : <div className="hs-slots">{slots.slots.map((s) => (
                      <button type="button" key={s.start} disabled={!s.available} className={`hs-slot ${slot === s.start ? 'on' : ''}`} onClick={() => setSlot(s.start)}>
                        {slotLabel(s)}{!s.available && <span className="tiny"> · Full</span>}
                      </button>))}</div>}
                {errors.slot && <p className="small" style={{ color: 'var(--red, #c0392b)' }}>{errors.slot}</p>}
              </div>
            )}
          </section>

          <section className="card card-p">
            <h3>3. Anything they should know?</h3>
            <textarea className="textarea mt-2" rows={3} maxLength={600} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Gate code, parking, what is wrong…" />
          </section>
        </div>

        <aside className="pf-side">
          <div className="pf-card">
            <h3>{cart.business?.name}</h3>
            {items.map((i) => (
              <div key={i.service_id} className="hs-cartline">
                <div className="grow"><div>{i.title}</div>
                  {i.pricing_model !== 'fixed' && (
                    <div className="row" style={{ gap: 6, marginTop: 4 }}>
                      <input className="input" style={{ width: 80, padding: '4px 8px' }} type="number" defaultValue={i.qty} aria-label={`Quantity for ${i.title}`}
                             onBlur={(e) => { const n = Number(e.target.value); if (n !== i.qty) setQty(i, n); }} />
                      <span className="tiny muted">{i.unit_label} × {rupeeText(i.unit_price)}</span>
                    </div>)}
                </div>
                <b>{rupeeText(i.line_total)}</b>
                <button type="button" className="btn btn-icon btn-ghost" onClick={() => remove(i)} aria-label={`Remove ${i.title}`}><Trash /></button>
              </div>
            ))}
            <div className="hs-line total"><span>Total</span><b>{rupeeText(cart.totals.total)}</b></div>
            <p className="small muted mt-2">Pay the provider after the service is done. No online payment is taken now.</p>
            {error && <Notice type="err">{error}</Notice>}
            <button className="btn btn-primary btn-block mt-2" disabled={busy || cart.issues.length > 0}>{busy ? <><span className="spinner" /> Booking…</> : 'Request booking'}</button>
            <p className="tiny muted mt-2">The provider confirms your request. You can cancel until work starts.</p>
          </div>
        </aside>
      </form>
    </div>
  );
}
