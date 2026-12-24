import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useSeo } from '../service-site/useSeo.js';
import { Crumbs, Empty, LoadError, Pagination, SkeletonGrid } from '../components/ui.jsx';
import { Search } from '../components/Icons.jsx';
import HomeBusinessCard from '../components/services/HomeBusinessCard.jsx';
import { CITIES } from '../utils/format.js';
import { cleanParams } from '../utils/servicesPlatform.js';

/** /services/home — find a home service business near you. */
export default function HomeServices() {
  const [sp, setSp] = useSearchParams();
  const f = { q: sp.get('q') || '', category: sp.get('category') || '', city: sp.get('city') || '', pincode: sp.get('pincode') || '', sort: sp.get('sort') || '', page: Number(sp.get('page')) || 1 };
  const [q, setQ] = useState(f.q);
  const [pin, setPin] = useState(f.pincode);
  const [cats, setCats] = useState([]);
  const [res, setRes] = useState(null);
  const [error, setError] = useState(null);

  useSeo({
    title: 'Home services near you | RNI Realestate',
    description: 'Book plumbing, electrical, AC, painting, carpentry, cleaning, pest control and appliance repair from trusted local providers.',
    canonical: `${window.location.origin}/services/home`,
  });

  useEffect(() => { api.get('/service-categories', { params: { division: 'home' } }).then(({ data }) => setCats(data.data || [])).catch(() => {}); }, []);
  useEffect(() => { setQ(f.q); setPin(f.pincode); }, [f.q, f.pincode]);

  const key = sp.toString();
  useEffect(() => {
    let live = true;
    setRes(null); setError(null);
    api.get('/home-services/businesses', { params: cleanParams({ ...f, page: f.page > 1 ? f.page : '', limit: 12 }) })
      .then(({ data }) => { if (live) setRes(data); })
      .catch((e) => { if (live) setError(e); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = (patch) => setSp(cleanParams({ ...f, page: '', ...patch }));
  const submit = (e) => {
    e.preventDefault();
    if (pin && !/^\d{6}$/.test(pin)) { setPin(''); return update({ q: q.trim(), pincode: '' }); }
    update({ q: q.trim(), pincode: pin });
  };

  return (
    <div className="svc">
      <div className="pagehead"><div className="container">
        <Crumbs items={[{ to: '/services', label: 'Services' }, { label: 'Home Services' }]} />
        <h1>Home Services</h1>
        <p>Compare trusted providers, pick a time slot and book. Pay after the service is done.</p>
      </div></div>

      <section className="section-sm"><div className="container">
        <form className="hs-filters" onSubmit={submit}>
          <div className="input-icon"><Search /><input className="input" placeholder="What do you need? e.g. AC repair" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></div>
          <select className="select" value={f.city} onChange={(e) => update({ city: e.target.value })} aria-label="City">
            <option value="">All cities</option>{CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input className="input" inputMode="numeric" maxLength={6} placeholder="Pincode" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} aria-label="Pincode" />
          <select className="select" value={f.sort} onChange={(e) => update({ sort: e.target.value })} aria-label="Sort">
            <option value="">Newest</option><option value="rating">Top rated</option><option value="popular">Most booked</option>
          </select>
          <button className="btn btn-primary">Search</button>
        </form>

        <div className="pills mb-3">
          <button className={`pill ${!f.category ? 'on' : ''}`} onClick={() => update({ category: '' })}>All</button>
          {cats.map((c) => <button key={c.key} className={`pill ${f.category === c.key ? 'on' : ''}`} onClick={() => update({ category: c.key })}>{c.label}</button>)}
        </div>

        {error ? <LoadError message={errMsg(error)} onRetry={() => setSp(sp)} />
          : !res ? <SkeletonGrid count={6} cols="g-3" />
          : res.data.length === 0 ? <Empty title="No providers found" action={<button className="btn btn-outline" onClick={() => setSp({})}>Clear filters</button>}>Try another category or city, or remove the pincode.</Empty>
          : (<>
              <p className="muted small mb-2">{res.total} provider{res.total === 1 ? '' : 's'}</p>
              <div className="pro-grid">{res.data.map((b) => <HomeBusinessCard key={b.id} b={b} />)}</div>
              <Pagination page={res.page} pages={res.pages} onChange={(page) => { update({ page }); window.scrollTo(0, 0); }} />
            </>)}

        <p className="small muted mt-4">Offer home services yourself? <Link to="/register/service" className="strong">Register as a provider</Link></p>
      </div></section>
    </div>
  );
}
