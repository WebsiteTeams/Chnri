import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import BankAuctionCard from '../components/BankAuctionCard.jsx';
import { Empty, LoadError, Pagination, SkeletonGrid } from '../components/ui.jsx';
import { useSeo } from '../service-site/useSeo.js';
import { CATEGORIES, POSSESSION, toQuery } from '../utils/bankAuction.js';
import { money } from '../utils/format.js';
import { Search, Building, Filter, X } from '../components/Icons.jsx';

const TABS = [['upcoming', 'Upcoming'], ['live', 'Live'], ['completed', 'Completed'], ['active', 'All active']];
const SORTS = [['auction-date', 'Auction date'], ['newest', 'Newest listings'], ['price-low', 'Reserve price: low to high'], ['price-high', 'Reserve price: high to low']];
const FILTER_KEYS = ['bank', 'state', 'district', 'city', 'category', 'type', 'minPrice', 'maxPrice', 'from', 'to', 'possession'];

/** /bank-auction-properties: the public list. Every filter and the sort go to the server; the address holds them all. */
export default function BankAuctions() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [stats, setStats] = useState(null);
  const [options, setOptions] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(params.get('q') || '');

  const status = params.get('status') || 'upcoming';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const sort = params.get('sort') || 'auction-date';
  const query = useMemo(() => Object.fromEntries(params.entries()), [params]);

  useSeo({
    title: 'Bank Auction Properties in India | RNI Real Estate',
    description: 'Explore bank auction properties across India. Discover auction information, property details and official bidding links.',
    canonical: `${window.location.origin}/bank-auction-properties`,
    jsonLd: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Bank Auction Properties', description: 'Bank auction properties listed with their official auction notices.' },
  });

  const set = useCallback((patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v === '' || v === null || v === undefined) next.delete(k); else next.set(k, v); }
    if (!('page' in patch)) next.delete('page'); // a new filter starts again from page one
    setParams(next, { replace: true });
  }, [params, setParams]);

  useEffect(() => { api.get('/public/bank-auctions/statistics').then((r) => setStats(r.data.data)).catch(() => setStats(null)); }, []);
  useEffect(() => {
    api.get('/public/bank-auctions/filters', { params: toQuery({ state: query.state, district: query.district }) })
      .then((r) => setOptions(r.data.data)).catch(() => setOptions(null));
  }, [query.state, query.district]);

  const load = useCallback(() => {
    setError(''); setData(null);
    const search = toQuery({ ...query, status, limit: 12, page, sort });
    api.get('/public/bank-auctions', { params: search }).then((r) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, [query, status, page, sort]);
  useEffect(() => { load(); }, [load]);

  const activeFilters = FILTER_KEYS.filter((k) => query[k]);
  const clear = () => { setQ(''); setParams(new URLSearchParams({ status }), { replace: true }); };

  return (
    <>
      <section className="ba-hero ba-hero-list">
        <div className="container">
          <span className="eyebrow" style={{ color: 'var(--gold-400)' }}>Bank auctions</span>
          <h1>Bank Auction Properties</h1>
          <p className="lede">Explore bank auction properties across India. Discover verified auction information, property details and official bidding links.</p>

          <form className="ba-search card" role="search" onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() }); }}>
            <label className="ba-search-field">
              <Search aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title, bank, location or auction reference" aria-label="Search bank auction properties" />
            </label>
            <label className="ba-search-select"><span className="sr-only">Property category</span>
              <select className="select" value={query.category || ''} onChange={(e) => set({ category: e.target.value })} aria-label="Property category">
                <option value="">All categories</option>
                {CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="ba-search-select"><span className="sr-only">Auction on or after</span>
              <input className="input" type="date" value={query.from || ''} onChange={(e) => set({ from: e.target.value })} aria-label="Auction on or after" />
            </label>
            <button className="btn btn-primary"><Search /> Search</button>
          </form>

          <ul className="ba-stats" aria-label="Auction statistics">
            <li><strong>{stats ? stats.total : '—'}</strong><span>Auction properties</span></li>
            <li><strong>{stats ? stats.upcoming : '—'}</strong><span>Upcoming</span></li>
            <li><strong>{stats ? stats.live : '—'}</strong><span>Live now</span></li>
            <li><strong>{stats ? stats.banks : '—'}</strong><span>Banks listed</span></li>
            <li><strong>{stats ? stats.locations : '—'}</strong><span>Locations</span></li>
          </ul>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="ba-tabs">
            <div className="ba-segment" role="tablist" aria-label="Auction status">
            {TABS.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={status === k} className={status === k ? 'on' : ''} onClick={() => set({ status: k })}>{label}</button>
            ))}
            </div>
            <button className="pill" onClick={() => set({ status: status === 'expired' ? 'upcoming' : 'expired' })} aria-pressed={status === 'expired'}>Expired</button>
            <button className="pill" onClick={() => set({ status: status === 'cancelled' ? 'upcoming' : 'cancelled' })} aria-pressed={status === 'cancelled'}>Cancelled</button>
          </div>

          <div className="pills ba-cats" role="group" aria-label="Quick category">
            {[['', 'All types'], ...CATEGORIES].map(([k, v]) => (
              <button type="button" key={k} className={`pill ${(query.category || '') === k ? 'on' : ''}`} aria-pressed={(query.category || '') === k} onClick={() => set({ category: k })}>{v}</button>
            ))}
          </div>

          <div className="ba-layout">
            <aside className={`ba-filters card card-p ${open ? 'open' : ''}`} aria-label="Filters">
              <div className="ba-filters-head">
                <h2 className="ba-filters-title"><Filter /> Filters</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button type="button" className="link-btn" onClick={clear} disabled={!activeFilters.length && !query.q}>Clear all</button>
                  <button type="button" className="btn btn-icon btn-ghost ba-filters-close" onClick={() => setOpen(false)} aria-label="Close filters"><X /></button>
                </div>
              </div>
              <FilterSelect label="Bank" value={query.bank} onChange={(v) => set({ bank: v })} options={options?.banks} />
              <FilterSelect label="State" value={query.state} onChange={(v) => set({ state: v, district: '', city: '' })} options={options?.states} />
              <FilterSelect label="District" value={query.district} onChange={(v) => set({ district: v, city: '' })} options={options?.districts} />
              <FilterSelect label="City" value={query.city} onChange={(v) => set({ city: v })} options={options?.cities} />
              <FilterSelect label="Property type" value={query.type} onChange={(v) => set({ type: v })} options={options?.types} />
              <div className="field"><label htmlFor="ba-possession">Possession</label>
                <select id="ba-possession" className="select" value={query.possession || ''} onChange={(e) => set({ possession: e.target.value })}>
                  <option value="">Any</option>
                  {POSSESSION.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="field"><label htmlFor="ba-min">Reserve price (₹)</label>
                <div className="row" style={{ gap: 8 }}>
                  <input id="ba-min" className="input" inputMode="numeric" placeholder="Min" value={query.minPrice || ''} onChange={(e) => set({ minPrice: e.target.value.replace(/\D/g, '') })} />
                  <input className="input" inputMode="numeric" placeholder="Max" aria-label="Maximum reserve price" value={query.maxPrice || ''} onChange={(e) => set({ maxPrice: e.target.value.replace(/\D/g, '') })} />
                </div>
                {options?.price?.max ? <span className="hint">Listed from {money(options.price.min)} to {money(options.price.max)}</span> : null}
              </div>
              <div className="field"><label htmlFor="ba-from">Auction date from</label>
                <input id="ba-from" className="input" type="date" value={query.from || ''} onChange={(e) => set({ from: e.target.value })} />
              </div>
              <div className="field"><label htmlFor="ba-to">Auction date to</label>
                <input id="ba-to" className="input" type="date" value={query.to || ''} onChange={(e) => set({ to: e.target.value })} />
              </div>
              <button type="button" className="btn btn-outline btn-block" onClick={clear} disabled={!activeFilters.length && !query.q}>Clear all filters</button>
            </aside>

            <div className="ba-results">
              <div className="row-between wrap ba-toolbar">
                <h2 className="result-count" aria-live="polite">{data ? `${data.total} auction propert${data.total === 1 ? 'y' : 'ies'}` : 'Loading…'}</h2>
                <div className="row" style={{ gap: 10 }}>
                  <button type="button" className="btn btn-outline btn-sm ba-filters-open" onClick={() => setOpen(true)}><Filter /> Filters{activeFilters.length ? ` (${activeFilters.length})` : ''}</button>
                  <label className="ba-sort"><span className="small muted">Sort by</span>
                    <select className="select" value={sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort by">
                      {SORTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                </div>
              </div>

              {activeFilters.length > 0 && (
                <div className="ba-chips" aria-label="Active filters">
                  {activeFilters.map((k) => <button key={k} className="chipopt on" onClick={() => set({ [k]: '' })} aria-label={`Remove filter ${k}`}>{k}: {query[k]} <X style={{ width: 12, height: 12 }} /></button>)}
                </div>
              )}

              {error ? <LoadError title="We could not load the auction properties" message={error} onRetry={load} />
                : data === null ? <SkeletonGrid count={6} cols="ba-grid" />
                  : data.data.length === 0 ? (
                    <Empty icon={Building} title="No bank auction properties are currently available."
                           action={<button className="btn btn-primary" onClick={clear}>Clear filters and show all</button>}>
                      {activeFilters.length || query.q ? 'Nothing matches these filters.' : 'Please check again soon.'}
                    </Empty>
                  ) : (
                    <>
                      <div className="grid ba-grid">{data.data.map((p) => <BankAuctionCard key={p.id} item={p} />)}</div>
                      <Pagination page={data.page} pages={data.pages} onChange={(n) => { set({ page: String(n) }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
                    </>
                  )}

              <p className="tiny muted ba-note">Listings are submitted by banks and their representatives and checked by RNI before they appear here. RNI does not conduct auctions. Dates are shown in Indian time.</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function FilterSelect({ label, value, onChange, options }) {
  const id = `ba-${label.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value || ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {(options || []).map((o) => <option key={o.value} value={o.value}>{o.value} ({o.count})</option>)}
        {value && !(options || []).some((o) => o.value === value) && <option value={value}>{value}</option>}
      </select>
    </div>
  );
}
