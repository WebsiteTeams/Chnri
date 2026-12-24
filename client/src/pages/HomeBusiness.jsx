import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useSeo } from '../service-site/useSeo.js';
import { Avatar, Crumbs, Empty, LoadError, Modal, PageLoader, Stars } from '../components/ui.jsx';
import { Check, Clock, MapPin, Phone, Shield, Whatsapp, Wrench } from '../components/Icons.jsx';
import { clampQty, hoursSummary, lineTotal, priceLabel, qtyRange, rupeeText, cartCount } from '../utils/homeServices.js';
import { ratingText, whatsappLink } from '../utils/servicesPlatform.js';
import { shortDate } from '../utils/format.js';

function ServiceRow({ s, disabled, inCart, onAdd }) {
  const range = qtyRange(s.pricing);
  const [qty, setQty] = useState(inCart || range.min);
  useEffect(() => { if (inCart) setQty(inCart); }, [inCart]);
  return (
    <div className="hs-svc">
      {s.images?.[0] && <img src={s.images[0]} alt="" loading="lazy" />}
      <div className="grow">
        <h4>{s.title}</h4>
        {s.description && <p className="small muted clamp-3">{s.description}</p>}
        {s.inclusions?.length > 0 && <ul className="hs-inc">{s.inclusions.slice(0, 5).map((x) => <li key={x}><Check width={13} height={13} /> {x}</li>)}</ul>}
        <div className="tiny muted"><Clock width={12} height={12} /> About {s.duration_minutes} min</div>
      </div>
      <div className="act">
        <div className="strong">{priceLabel(s.pricing)}</div>
        {!range.fixed && (
          <label className="hs-qty">
            <span className="tiny muted">{s.pricing.unit_label || (s.pricing.model === 'hourly' ? 'Hours' : 'Units')}</span>
            <input className="input" type="number" min={range.min} max={range.max} value={qty}
                   onChange={(e) => setQty(e.target.value)} onBlur={() => setQty(clampQty(s.pricing, qty))} aria-label="Quantity" />
          </label>
        )}
        {!range.fixed && <div className="tiny muted">{rupeeText(lineTotal(s.pricing, qty))}</div>}
        <button className={`btn btn-sm ${inCart ? 'btn-outline' : 'btn-primary'}`} disabled={disabled} onClick={() => onAdd(s, clampQty(s.pricing, qty))}>
          {inCart ? 'Update' : 'Add to cart'}
        </button>
      </div>
    </div>
  );
}

export default function HomeBusiness() {
  const { slug } = useParams();
  const [sp] = useSearchParams();
  const preview = sp.get('preview') === '1';
  const { user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const loc = useLocation();
  const [b, setB] = useState(null);
  const [error, setError] = useState(null);
  const [cart, setCart] = useState(null);
  const [replace, setReplace] = useState(null); // { service, qty }
  const [more, setMore] = useState({ items: [], page: 1, busy: false });

  useEffect(() => {
    let live = true;
    setB(null); setError(null);
    api.get(`/home-services/businesses/${slug}`, { params: preview ? { preview: 1 } : undefined })
      .then(({ data }) => { if (live) { setB(data.data); setMore({ items: data.data.reviews?.items || [], page: 1, busy: false }); } })
      .catch((e) => { if (live) setError(e); });
    window.scrollTo(0, 0);
    return () => { live = false; };
  }, [slug, preview]);

  const loadCart = useCallback(() => (user ? api.get('/home-services/cart').then(({ data }) => setCart(data.data)).catch(() => {}) : Promise.resolve()), [user]);
  useEffect(() => { loadCart(); }, [loadCart]);

  useSeo(b && !preview ? {
    title: `${b.business_name} | Home services | RNI Realestate`,
    description: (b.tagline || b.about || `${b.business_name} on RNI Home Services.`).slice(0, 158),
    canonical: `${window.location.origin}/services/home/${b.slug}`,
    image: b.cover_image || b.logo || undefined,
  } : null, { noindex: !b || preview });

  async function add(service, qty, replaceCart = false) {
    if (!user) { nav(`/login?next=${encodeURIComponent(loc.pathname)}`); return; }
    try {
      const { data } = await api.put('/home-services/cart/items', { service_id: service.id, qty, ...(replaceCart ? { replace_cart: true } : {}) });
      setCart(data.data); setReplace(null);
      toast.success(`${service.title} added to your cart`);
    } catch (e) {
      if (e.response?.status === 409 && !replaceCart) setReplace({ service, qty });
      else toast.error(errMsg(e));
    }
  }

  async function moreReviews() {
    setMore((m) => ({ ...m, busy: true }));
    try {
      const { data } = await api.get('/service-reviews', { params: { business: slug, page: more.page + 1 } });
      setMore((m) => ({ items: [...m.items, ...data.data], page: data.page, busy: false }));
    } catch (e) { toast.error(errMsg(e)); setMore((m) => ({ ...m, busy: false })); }
  }

  if (error) {
    return (
      <div className="container section">
        {error.response?.status === 404
          ? <Empty title="Provider not found" action={<Link className="btn btn-primary" to="/services/home">Browse home services</Link>}>This provider is not taking bookings or the link is out of date.</Empty>
          : <LoadError message={errMsg(error)} onRetry={() => window.location.reload()} />}
      </div>
    );
  }
  if (!b) return <PageLoader />;

  const rating = ratingText(b.rating);
  const mine = cart?.business?.slug === b.slug ? cart : null;
  const qtyIn = (id) => mine?.items.find((i) => i.service_id === id)?.qty || 0;
  const count = cartCount(mine);
  const bookable = b.accepting_bookings && !preview;
  const wa = whatsappLink(b.contact?.whatsapp, `Hi ${b.business_name}, I found you on RNI Realestate.`);
  const hasMore = more.items.length < (b.reviews?.count || 0);

  return (
    <div className="svc hs">
      {preview && <div className="pf-preview"><div className="container">Preview{b.status ? ` · ${String(b.status).replace(/_/g, ' ')}` : ''}. Customers cannot book until this is published.</div></div>}
      <div className="hs-cover" style={b.cover_image ? { backgroundImage: `url(${b.cover_image})` } : undefined} />
      <div className="container">
        <div className="hs-head">
          <div className="hs-logo">{b.logo ? <img src={b.logo} alt="" /> : <Avatar name={b.business_name} size="xl" />}</div>
          <div className="hs-id">
            <Crumbs items={[{ to: '/services', label: 'Services' }, { to: '/services/home', label: 'Home Services' }, { label: b.business_name }]} />
            <h1>{b.business_name}{b.verified && !preview && <span className="badge badge-green" style={{ fontSize: 13 }}><Shield width={14} height={14} /> Verified</span>}</h1>
            {b.tagline && <p className="des">{b.tagline}</p>}
            <div className="pf-facts">
              {b.cities?.length > 0 && <span><MapPin width={16} height={16} /> {b.cities.join(', ')}</span>}
              {rating && <span><Stars value={b.rating.avg} /> {rating.score} · {rating.count}</span>}
              {b.completed_count > 0 && <span><Check width={16} height={16} /> {b.completed_count} jobs completed</span>}
              {!b.accepting_bookings && <span className="badge badge-amber">Not taking bookings right now</span>}
            </div>
          </div>
        </div>
      </div>

      <div className="container pf-layout">
        <main>
          <section className="pf-sec" id="services"><h2>Services</h2>
            {b.services.length === 0 ? <p className="muted">No services listed yet.</p>
              : b.services.map((s) => <ServiceRow key={s.id} s={s} disabled={!bookable} inCart={qtyIn(s.id)} onAdd={add} />)}
            <p className="small muted mt-3">Prices are fixed when you book. You pay the provider after the work is done.</p>
          </section>

          {b.about && <section className="pf-sec"><h2>About</h2><div className="pf-about">{b.about}</div></section>}

          <section className="pf-sec"><h2>Where they work</h2>
            <div className="stack" style={{ gap: 10 }}>
              {b.service_areas.map((a) => (
                <div key={a.city} className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                  <MapPin width={18} height={18} style={{ flex: 'none', marginTop: 3 }} />
                  <div><b>{a.city}</b>
                    {a.localities?.length > 0 && <div className="small muted">{a.localities.join(', ')}</div>}
                    {a.pincodes?.length > 0 && <div className="tiny muted">Pincodes: {a.pincodes.join(', ')}</div>}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {b.images?.length > 0 && <section className="pf-sec"><h2>Gallery</h2><div className="hs-gallery">{b.images.map((src) => <img key={src} src={src} alt="" loading="lazy" />)}</div></section>}

          <section className="pf-sec" id="reviews"><h2>Reviews</h2>
            {rating ? <div className="pf-rating"><div className="big">{rating.score}</div><div><Stars value={b.rating.avg} /><div className="small muted">{rating.count}</div></div></div>
              : <p className="muted">No reviews yet. Customers can review once a job is completed.</p>}
            {more.items.map((r) => (
              <div key={r.id} className="pf-rev">
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}><div><b>{r.reviewer}</b> <Stars value={r.rating} /></div><span className="small muted">{shortDate(r.created_at)}</span></div>
                {r.title && <div style={{ fontWeight: 600, marginTop: 4 }}>{r.title}</div>}
                {r.comment && <p style={{ margin: '4px 0 0' }}>{r.comment}</p>}
                {r.reply && <div className="reply"><b>Response from {b.business_name}</b><div>{typeof r.reply === 'string' ? r.reply : r.reply.text}</div></div>}
              </div>
            ))}
            {hasMore && <button className="btn btn-outline btn-sm mt-3" disabled={more.busy} onClick={moreReviews}>{more.busy ? 'Loading…' : 'Show more reviews'}</button>}
          </section>
        </main>

        <aside className="pf-side">
          <div className="pf-card">
            <h3>Hours</h3>
            <p className="small" style={{ margin: '8px 0 0' }}><Clock width={14} height={14} /> {hoursSummary(b.working_hours)}</p>
            <p className="tiny muted mt-1">Book at least {b.availability.lead_time_hours} hour{b.availability.lead_time_hours === 1 ? '' : 's'} ahead.</p>
          </div>
          <div className="pf-card">
            <h3>Your cart</h3>
            {!user ? <p className="small muted mt-1">Sign in to add services and book.</p>
              : count === 0 ? <p className="small muted mt-1">Nothing added from this provider yet.</p>
              : (<>
                  {mine.items.filter((i) => !i.unavailable).map((i) => <div key={i.service_id} className="hs-line"><span>{i.title}{i.qty > 1 ? ` × ${i.qty}` : ''}</span><b>{rupeeText(i.line_total)}</b></div>)}
                  <div className="hs-line total"><span>Total</span><b>{rupeeText(mine.totals.total)}</b></div>
                </>)}
            <Link className={`btn btn-primary btn-block mt-3 ${count === 0 ? 'disabled' : ''}`} to="/services/cart" aria-disabled={count === 0} onClick={(e) => { if (count === 0) e.preventDefault(); }}>
              {count === 0 ? 'Add a service to continue' : 'Continue to booking'}
            </Link>
          </div>
          {(b.contact?.phone || wa) && (
            <div className="pf-card"><h3>Contact</h3>
              <div className="stack" style={{ gap: 8, marginTop: 10 }}>
                {b.contact.phone && <a className="btn btn-outline btn-sm" href={`tel:${b.contact.phone}`}><Phone /> {b.contact.phone}</a>}
                {wa && <a className="btn btn-outline btn-sm" href={wa} target="_blank" rel="noopener noreferrer"><Whatsapp /> WhatsApp</a>}
              </div>
            </div>
          )}
        </aside>
      </div>

      {count > 0 && <div className="pf-bar"><div className="grow"><b>{rupeeText(mine.totals.total)}</b><div className="tiny muted">{count} item{count === 1 ? '' : 's'} in cart</div></div><Link className="btn btn-primary" to="/services/cart">Book</Link></div>}

      {replace && (
        <Modal title="Replace your cart?" onClose={() => setReplace(null)}
          footer={<><button className="btn btn-ghost" onClick={() => setReplace(null)}>Keep my cart</button><button className="btn btn-primary" onClick={() => add(replace.service, replace.qty, true)}>Replace</button></>}>
          <p>Your cart has services from <b>{cart?.business?.name || 'another provider'}</b>. A booking can include only one provider, so adding this will clear it.</p>
        </Modal>
      )}
    </div>
  );
}
