import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, Pagination, SkeletonGrid } from '../../../components/ui.jsx';
import { Calendar, Wrench } from '../../../components/Icons.jsx';
import { BOOKING_STATUS, dayLabel, paymentLabel, rupeeText, slotLabel, statusLabel } from '../../../utils/homeServices.js';

const CONFIG = {
  customer: { title: 'My bookings', api: '/service-bookings/mine', detail: (id) => `/dashboard/my-bookings/${id}`, who: (b) => b.business?.name },
  provider: { title: 'Bookings', api: '/service-bookings/received', detail: (id) => `/dashboard/provider/bookings/${id}`, who: (b) => b.customer?.name },
  admin: { title: 'Service bookings', api: '/service-bookings/admin', detail: (id) => `/dashboard/admin/service-bookings/${id}`, who: (b) => `${b.business?.name || ''} · ${b.customer?.name || ''}` },
};

/** The same list for the customer, the provider and RNI staff. */
export default function BookingList({ side }) {
  const cfg = CONFIG[side];
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') || '';
  const dispute = sp.get('dispute') || '';
  const q = sp.get('q') || '';
  const page = Number(sp.get('page')) || 1;
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [text, setText] = useState(q);

  const key = sp.toString();
  useEffect(() => {
    let live = true;
    setRes(null); setError('');
    const params = { limit: 15 };
    if (status) params.status = status;
    if (dispute) params.dispute = dispute;
    if (q) params.q = q;
    if (page > 1) params.page = page;
    api.get(cfg.api, { params }).then(({ data }) => { if (live) setRes(data); }).catch((e) => { if (live) setError(errMsg(e)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, side]);

  const set = (patch) => {
    const next = Object.fromEntries(Object.entries({ status, dispute, q, ...patch, page: '' }).filter(([, v]) => v));
    setSp(next);
  };
  const statuses = Object.keys(BOOKING_STATUS);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div><h2>{cfg.title}</h2>{res && <p className="muted small mt-1">{res.total} booking{res.total === 1 ? '' : 's'}</p>}</div>
        {side === 'customer' && <Link to="/services/home" className="btn btn-primary">Book a service</Link>}
        {side === 'admin' && (
          <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); set({ q: text.trim() }); }}>
            <input className="input" placeholder="Booking number" value={text} onChange={(e) => setText(e.target.value)} aria-label="Booking number" />
            <button className="btn btn-outline">Find</button>
          </form>
        )}
      </div>

      <div className="pills">
        <button className={`pill ${!status && !dispute ? 'on' : ''}`} onClick={() => set({ status: '', dispute: '' })}>All{res?.counts && !status ? ` (${Object.values(res.counts).reduce((a, b) => a + b, 0)})` : ''}</button>
        {statuses.map((s) => (
          <button key={s} className={`pill ${status === s ? 'on' : ''}`} onClick={() => set({ status: s, dispute: '' })}>
            {statusLabel(s)[0]}{res?.counts ? ` (${res.counts[s] || 0})` : ''}
          </button>
        ))}
        {side === 'admin' && <button className={`pill ${dispute ? 'on' : ''}`} onClick={() => set({ dispute: dispute ? '' : 'open', status: '' })}>Open disputes</button>}
      </div>

      {error ? <LoadError message={error} onRetry={() => setSp(sp)} />
        : !res ? <SkeletonGrid count={4} cols="g-2" />
        : res.data.length === 0 ? (
          <Empty icon={Wrench} title="No bookings here"
                 action={side === 'customer' ? <Link to="/services/home" className="btn btn-primary">Browse home services</Link> : null}>
            {side === 'customer' ? 'When you book a home service it appears here, with its progress.' : 'Nothing matches this filter.'}
          </Empty>
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            {res.data.map((b) => {
              const [label, cls] = statusLabel(b.status);
              return (
                <Link key={b.id} to={cfg.detail(b.id)} className="card card-p hs-booking">
                  <div className="row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
                    <div><b>{b.booking_no}</b> <span className="muted small">· {cfg.who(b)}</span></div>
                    <div className="row" style={{ gap: 6 }}>
                      {b.dispute?.status === 'open' && <span className="badge badge-red">Dispute</span>}
                      <span className={`badge ${cls}`}>{label}</span>
                    </div>
                  </div>
                  <div className="small mt-1">{b.items.map((i) => i.title).join(', ')}</div>
                  <div className="row small muted mt-1" style={{ gap: 14, flexWrap: 'wrap' }}>
                    <span><Calendar width={14} height={14} /> {dayLabel(b.schedule.date)} · {slotLabel(b.schedule)}</span>
                    <span>{rupeeText(b.totals.total)} · {paymentLabel(b.payment.status)}</span>
                  </div>
                </Link>
              );
            })}
            <Pagination page={res.page} pages={res.pages} onChange={(p) => setSp({ ...Object.fromEntries([...sp]), page: String(p) })} />
          </div>
        )}
    </div>
  );
}
