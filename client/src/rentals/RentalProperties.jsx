import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { Empty, LoadError, Pagination, SkeletonGrid } from '../components/ui.jsx';
import { Building, Plus, Search } from '../components/Icons.jsx';
import { PROPERTY_STATUS, PROPERTY_TYPES, typeLabel } from '../utils/rental.js';
import { BedBar } from './RentalHome.jsx';

export default function RentalProperties() {
  const { org } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState(params.get('q') || '');
  const query = params.toString();

  const set = useCallback((key, value) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    return next;
  }, { replace: true }), [setParams]);

  useEffect(() => {
    if (typed === (params.get('q') || '')) return undefined;
    const timer = setTimeout(() => set('q', typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback((signal) => api.get(`/rentals/organizations/${org.id}/properties?limit=12&${query}`, { signal })
    .then((r) => { setData(r.data); setError(''); }).catch((e) => { if (e.code !== 'ERR_CANCELED') setError(errMsg(e)); }), [org.id, query]);
  useEffect(() => { const c = new AbortController(); load(c.signal); return () => c.abort(); }, [load]);

  const canAdd = org.permissions.includes('property.create');
  const filtered = ['q', 'type', 'status', 'archived'].some((k) => params.get(k));
  const select = (key, label, options) => (
    <select className="select" aria-label={label} value={params.get(key) || ''} onChange={(e) => set(key, e.target.value)}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div><h2>Properties</h2>{data && <p className="muted small">{data.pagination.total} {filtered ? 'matching' : 'in total'}</p>}</div>
        {canAdd && <Link to="/rentals/properties/new" className="btn btn-primary"><Plus /> Add property</Link>}
      </div>
      <div className="rn-filters">
        <div className="input-icon rn-grow"><Search /><input className="input" type="search" placeholder="Search name, locality or city" aria-label="Search properties" value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
        {select('type', 'Property type', [['', 'All types'], ...PROPERTY_TYPES])}
        {select('status', 'Status', [['', 'Any status'], ...Object.entries(PROPERTY_STATUS).map(([k, v]) => [k, v[0]])])}
        {select('sort', 'Sort by', [['', 'Name A–Z'], ['newest', 'Newest first']])}
        {select('archived', 'Archive', [['', 'Current'], ['true', 'Archived']])}
      </div>

      {error ? <LoadError title="We could not load the properties" message={error} onRetry={() => load()} />
        : !data ? <SkeletonGrid count={6} cols="g-3" />
          : data.data.length === 0 ? (
            <Empty icon={Building} title={filtered ? 'Nothing matches' : 'No properties yet'}
                   action={filtered ? <button type="button" className="btn btn-outline" onClick={() => { setTyped(''); setParams({}, { replace: true }); }}>Clear filters</button>
                     : canAdd ? <Link to="/rentals/properties/new" className="btn btn-primary">Add your first property</Link> : null}>
              {filtered ? 'Try another search or filter.' : 'Properties you can access appear here.'}
            </Empty>
          ) : (
            <div className="rn-grid">
              {data.data.map((p) => (
                <Link key={p.id} to={`/rentals/properties/${p.id}`} className="card card-hover rn-property">
                  <div className="rn-cover">{p.images[0] ? <img src={p.images[0]} alt="" loading="lazy" /> : <Building />}</div>
                  <div className="rn-property-body">
                    <div className="row wrap" style={{ gap: 6 }}>
                      <span className="badge badge-outline">{typeLabel(p.type)}</span>
                      <span className={`badge ${PROPERTY_STATUS[p.status][1]}`}>{p.archived ? 'Archived' : PROPERTY_STATUS[p.status][0]}</span>
                    </div>
                    <h3>{p.name}</h3>
                    <p className="small muted">{p.address.locality}, {p.address.city}</p>
                    <p className="small">{p.counts.floors} floors · {p.counts.rooms} rooms · <b>{p.counts.beds} beds</b>{p.counts.beds > 0 && `, ${p.counts.available} available`}</p>
                    {p.counts.beds > 0 && <BedBar counts={p.counts} />}
                  </div>
                </Link>
              ))}
            </div>
          )}
      {data && <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={(n) => set('page', n > 1 ? String(n) : '')} />}
    </div>
  );
}
