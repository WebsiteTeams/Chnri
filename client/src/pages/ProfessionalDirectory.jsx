import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useSeo } from '../service-site/useSeo.js';
import { Crumbs, Empty, LoadError, Pagination, SkeletonGrid } from '../components/ui.jsx';
import { Search } from '../components/Icons.jsx';
import ProfessionalCard from '../components/services/ProfessionalCard.jsx';
import { CITIES } from '../utils/format.js';
import { MODE_LABEL, cleanParams } from '../utils/servicesPlatform.js';

export default function ProfessionalDirectory() {
  const [sp, setSp] = useSearchParams();
  const f = { q: sp.get('q') || '', category: sp.get('category') || '', city: sp.get('city') || '', mode: sp.get('mode') || '', sort: sp.get('sort') || '', page: Number(sp.get('page')) || 1 };
  const [q, setQ] = useState(f.q);
  const [cats, setCats] = useState([]);
  const [res, setRes] = useState(null);
  const [error, setError] = useState(null);

  useSeo({
    title: 'Find verified professionals | RNI Realestate',
    description: 'Architects, engineers, interior designers, valuers, advocates, chartered accountants and consultants. Compare portfolios and send an enquiry.',
    canonical: `${window.location.origin}/services/professionals`,
  });

  useEffect(() => { api.get('/service-categories', { params: { division: 'professional' } }).then(({ data }) => setCats(data.data || [])).catch(() => {}); }, []);
  useEffect(() => { setQ(f.q); }, [f.q]);

  const key = sp.toString();
  useEffect(() => {
    let live = true;
    setRes(null); setError(null);
    api.get('/professional-services', { params: cleanParams({ ...f, page: f.page > 1 ? f.page : '', limit: 12 }) })
      .then(({ data }) => { if (live) setRes(data); })
      .catch((e) => { if (live) setError(e); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = (patch) => setSp(cleanParams({ ...f, page: '', ...patch, ...(patch.page > 1 ? {} : { page: '' }) }), { replace: false });

  return (
    <div className="svc">
      <div className="pagehead"><div className="container">
        <Crumbs items={[{ to: '/services', label: 'Services' }, { label: 'Professionals' }]} />
        <h1>Professional Services</h1>
        <p>Verified architects, engineers, valuers, advocates and consultants.</p>
      </div></div>

      <section className="section-sm"><div className="container">
        <form className="pro-filters" onSubmit={(e) => { e.preventDefault(); update({ q: q.trim() }); }}>
          <div className="input-icon"><Search /><input className="input" placeholder="Search by name, expertise or profession" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></div>
          <select className="select" value={f.city} onChange={(e) => update({ city: e.target.value })} aria-label="City">
            <option value="">All cities</option>{CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className="select" value={f.mode} onChange={(e) => update({ mode: e.target.value })} aria-label="Consultation mode">
            <option value="">Any consultation</option>{Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="select" value={f.sort} onChange={(e) => update({ sort: e.target.value })} aria-label="Sort">
            <option value="">Best match</option><option value="experience">Most experienced</option><option value="newest">Newest</option><option value="name">Name A–Z</option>
          </select>
        </form>

        <div className="pills mb-3">
          <button className={`pill ${!f.category ? 'on' : ''}`} onClick={() => update({ category: '' })}>All</button>
          {cats.map((c) => <button key={c.key} className={`pill ${f.category === c.key ? 'on' : ''}`} onClick={() => update({ category: c.key })}>{c.label}</button>)}
        </div>

        {error ? <LoadError message={errMsg(error)} onRetry={() => setSp(sp)} />
          : !res ? <SkeletonGrid count={6} cols="g-3" />
          : res.data.length === 0 ? <Empty title="No professionals found" action={<button className="btn btn-outline" onClick={() => setSp({})}>Clear filters</button>}>Try another category or city, or search with fewer words.</Empty>
          : (<>
              <p className="muted small mb-2">{res.total} professional{res.total === 1 ? '' : 's'}</p>
              <div className="pro-grid">{res.data.map((p) => <ProfessionalCard key={p.id} p={p} />)}</div>
              <Pagination page={res.page} pages={res.pages} onChange={(page) => { update({ page }); window.scrollTo(0, 0); }} />
            </>)}
      </div></section>
    </div>
  );
}
