import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import PropertyCard from '../components/PropertyCard.jsx';
import CompareTray from '../components/property/CompareTray.jsx';
import { Crumbs, Empty, LoadError, Pagination, SkeletonGrid } from '../components/ui.jsx';
import SaveSearch from '../components/bots/SaveSearch.jsx';
import { AMENITY_LIST, CITIES, TYPE_LABEL, PURPOSE_LABEL, money, titleCase } from '../utils/format.js';
import { activeChips, apiParams, clearFilters, readList, removeChip, toggleValue, withParams } from '../utils/listingQuery.js';
import { Search, Grid, List, X, Filter, Home as HomeIcon, MapPin } from '../components/Icons.jsx';

const PRICE_STEPS = [500000, 1000000, 2500000, 5000000, 10000000, 25000000, 50000000, 100000000];
const RENT_STEPS = [5000, 10000, 15000, 25000, 40000, 75000, 150000, 500000];
const AREA_STEPS = [500, 1000, 1500, 2000, 3000, 5000, 10000, 43560];
const FACINGS = ['East', 'West', 'North', 'South', 'North-East', 'North-West', 'South-East', 'South-West'];
const SORTS = [
  ['', 'Recommended'], ['relevance', 'Most relevant'], ['newest', 'Newest first'], ['price-low', 'Price: low to high'],
  ['price-high', 'Price: high to low'], ['area-high', 'Area: largest first'], ['area-low', 'Area: smallest first'], ['popular', 'Most viewed'],
];
const DEBOUNCE = 400;

export default function Properties() {
  const [params, setParams] = useSearchParams();
  const { isAuthed } = useAuth();
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [localities, setLocalities] = useState([]);
  const [favourites, setFavourites] = useState(new Set());
  const [drawer, setDrawer] = useState(false);

  const get = (k) => params.get(k) || '';
  const purpose = get('purpose') || 'sale';
  const rental = purpose !== 'sale';
  const steps = rental ? RENT_STEPS : PRICE_STEPS;
  const view = get('view') === 'list' ? 'list' : 'grid';
  const page = Number(get('page') || 1);
  const chips = activeChips(params, { money, title: titleCase, types: TYPE_LABEL });
  const query = JSON.stringify(apiParams(params));

  // each choice is a history entry, so Back undoes it; typing replaces its own
  const apply = useCallback((next, options) => setParams(next, options), [setParams]);
  const set = (patch) => apply(withParams(params, patch));

  const latest = useRef(params);
  latest.current = params;
  const [text, setText] = useState(get('q'));
  const [place, setPlace] = useState(get('locality'));
  const typed = useRef({ q: get('q'), locality: get('locality') });

  // Back / forward and chips change the address: the boxes follow it
  useEffect(() => {
    typed.current = { q: get('q'), locality: get('locality') };
    setText(get('q'));
    setPlace(get('locality'));
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (text === typed.current.q && place === typed.current.locality) return undefined;
    const timer = setTimeout(() => {
      typed.current = { q: text, locality: place };
      apply(withParams(latest.current, { q: text.trim(), locality: place.trim() }), { replace: true });
    }, DEBOUNCE);
    return () => clearTimeout(timer);
  }, [text, place, apply]);

  useEffect(() => {
    const stop = new AbortController();
    setLoading(true); setError('');
    api.get('/properties', { params: JSON.parse(query), signal: stop.signal })
      .then((r) => { setResult(r.data); setLoading(false); })
      .catch((e) => { if (!stop.signal.aborted) { setError(errMsg(e, 'Could not load properties')); setLoading(false); } });
    return () => stop.abort();
  }, [query, attempt]);

  useEffect(() => {
    const timer = setTimeout(() => {
      api.get('/properties/meta/localities', { params: { city: get('city') || undefined, q: place || undefined } })
        .then((r) => setLocalities(r.data.data)).catch(() => setLocalities([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [get('city'), place]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isAuthed) { setFavourites(new Set()); return; }
    api.get('/properties/favorites/mine').then((r) => setFavourites(new Set(r.data.data.map((p) => p.id)))).catch(() => {});
  }, [isAuthed]);

  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawer(false); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [drawer]);

  const search = (e) => {
    e.preventDefault();
    typed.current = { q: text, locality: place };
    apply(withParams(params, { q: text.trim(), locality: place.trim() }));
    document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' });
  };
  const setPurpose = (k) => set({ purpose: k, minPrice: '', maxPrice: '' });
  const toggle = (key, value) => apply(toggleValue(params, key, value));
  const on = (key, value) => readList(params, key).includes(String(value));

  const pills = (key, options) => (
    <div className="pills">
      {options.map(([v, label]) => (
        <button key={v} type="button" className={`pill ${on(key, v) ? 'on' : ''}`} aria-pressed={on(key, v)} onClick={() => toggle(key, v)}>{label}</button>
      ))}
    </div>
  );
  const select = (key, label, options, blank) => (
    <select className="select" aria-label={label} value={get(key)} onChange={(e) => set({ [key]: e.target.value })}>
      <option value="">{blank}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  const range = (min, max, values, label, name) => (
    <div className="grid g-2" style={{ gap: 10 }}>
      {select(min, `Minimum ${name}`, values.map((v) => [v, label(v)]), 'Min')}
      {select(max, `Maximum ${name}`, values.map((v) => [v, label(v)]), 'Max')}
    </div>
  );

  return (
    <div className="discover">
      <header className="discover-hero">
        <div className="container">
          <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Properties' }]} />
          <h1>Find Your Perfect Property</h1>
          <p>Homes, land and commercial spaces, each reviewed by our team before it is listed.</p>

          <form className="discover-search card" onSubmit={search} role="search">
            <div className="purpose-tabs" role="radiogroup" aria-label="Purpose">
              {Object.entries(PURPOSE_LABEL).map(([k, v]) => (
                <button key={k} type="button" role="radio" aria-checked={purpose === k} className={purpose === k ? 'on' : ''} onClick={() => setPurpose(k)}>{v}</button>
              ))}
            </div>
            <div className="search-fields">
              <label><span>City</span>
                <select className="select" value={get('city')} onChange={(e) => set({ city: e.target.value, locality: '' })}>
                  <option value="">All cities</option>
                  {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label><span>Locality</span>
                <input className="input" list="localities" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Start typing" autoComplete="off" />
                <datalist id="localities">{localities.map((l) => <option key={l.locality} value={l.locality}>{l.count} listings</option>)}</datalist>
              </label>
              <label><span>Property type</span>
                <select className="select" value={readList(params, 'type').length === 1 ? get('type') : ''} onChange={(e) => set({ type: e.target.value })}>
                  <option value="">{readList(params, 'type').length > 1 ? 'Several selected' : 'Any type'}</option>
                  {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label><span>Budget up to</span>
                {select('maxPrice', 'Budget up to', steps.map((s) => [s, money(s)]), 'No limit')}
              </label>
              <button className="btn btn-primary btn-lg" type="submit"><Search /> Search</button>
            </div>
          </form>
        </div>
      </header>

      <section className="section-sm" id="results">
        <div className="container listing-layout">
          {drawer && <div className="drawer-scrim" onClick={() => setDrawer(false)} />}
          <aside className={`filters card ${drawer ? 'open' : ''}`} aria-label="Filters" role={drawer ? 'dialog' : undefined} aria-modal={drawer || undefined}>
            <div className="filter-group row-between filter-head">
              <span className="row strong" style={{ gap: 8 }}><Filter style={{ width: 16, height: 16 }} /> Filters</span>
              <span className="row" style={{ gap: 6 }}>
                <button type="button" className="btn btn-xs btn-ghost" onClick={() => apply(clearFilters(params))} disabled={!chips.length}>Clear all</button>
                <button type="button" className="btn btn-xs btn-ghost drawer-close" onClick={() => setDrawer(false)} aria-label="Close filters"><X /></button>
              </span>
            </div>
            <div className="filter-scroll">
              <div className="filter-group"><h4>Keyword</h4>
                <div className="input-icon"><Search /><input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Title, area, description" aria-label="Keyword" /></div>
              </div>
              <div className="filter-group"><h4>Property type</h4>{pills('type', Object.entries(TYPE_LABEL))}</div>
              <div className="filter-group"><h4>{rental ? 'Monthly rent' : 'Price'}</h4>{range('minPrice', 'maxPrice', steps, money, 'price')}</div>
              <div className="filter-group"><h4>Bedrooms</h4>{pills('bhk', [1, 2, 3, 4, 5].map((n) => [n, n === 5 ? '5+ BHK' : `${n} BHK`]))}</div>
              <div className="filter-group"><h4>Area (sq.ft)</h4>{range('minArea', 'maxArea', AREA_STEPS, (v) => v.toLocaleString('en-IN'), 'area')}</div>
              <div className="filter-group"><h4>Furnishing</h4>{pills('furnishing', ['unfurnished', 'semi-furnished', 'fully-furnished'].map((v) => [v, titleCase(v)]))}</div>
              <div className="filter-group"><h4>Facing</h4>{select('facing', 'Facing', FACINGS.map((v) => [v, v]), 'Any')}</div>
              <div className="filter-group"><h4>Availability</h4>{select('availability', 'Availability', [['available', 'Available now'], ['under-construction', 'Under construction'], ['sold', 'Sold'], ['rented', 'Rented']], 'Open listings')}</div>
              <div className="filter-group"><h4>Amenities</h4>{pills('amenities', AMENITY_LIST.slice(0, 12).map((a) => [a, a]))}</div>
              <div className="filter-group"><h4>Posted by</h4>{select('postedBy', 'Posted by', [['owner', 'Owner'], ['agent', 'Agent'], ['builder', 'Builder']], 'Anyone')}</div>
              <div className="filter-group stack" style={{ gap: 10 }}>
                {[['verified', 'Verified listings only'], ['hasTour', 'With a 3D tour']].map(([k, label]) => (
                  <label className="checkline" key={k}><input type="checkbox" checked={get(k) === 'true'} onChange={(e) => set({ [k]: e.target.checked ? 'true' : '' })} /> {label}</label>
                ))}
              </div>
            </div>
            <div className="drawer-foot">
              <button type="button" className="btn btn-primary btn-block" onClick={() => setDrawer(false)}>
                Show {loading || !result ? '' : result.total} result{result?.total === 1 ? '' : 's'}
              </button>
            </div>
          </aside>

          <div style={{ minWidth: 0 }}>
            <div className="toolbar">
              <h2 className="result-count" aria-live="polite">
                {!result || loading ? 'Searching…' : `${result.total} propert${result.total === 1 ? 'y' : 'ies'}`}
                <small><MapPin /> {get('city') || 'All cities'} · {PURPOSE_LABEL[purpose]}</small>
              </h2>
              <div className="row wrap" style={{ gap: 10 }}>
                <button type="button" className="btn btn-outline btn-sm filter-open" onClick={() => setDrawer(true)}>
                  <Filter /> Filters{chips.length ? ` (${chips.length})` : ''}
                </button>
                <SaveSearch params={Object.fromEntries(params)} label={`${PURPOSE_LABEL[purpose]}${get('city') ? ` in ${get('city')}` : ''}`} />
                <select className="select btn-sm" style={{ height: 38, width: 'auto' }} aria-label="Sort by" value={get('sort')} onChange={(e) => set({ sort: e.target.value })}>
                  {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <div className="viewtoggle">
                  <button type="button" className={view === 'grid' ? 'on' : ''} onClick={() => set({ view: '' })} aria-label="Grid view" aria-pressed={view === 'grid'}><Grid /></button>
                  <button type="button" className={view === 'list' ? 'on' : ''} onClick={() => set({ view: 'list' })} aria-label="List view" aria-pressed={view === 'list'}><List /></button>
                </div>
              </div>
            </div>

            {chips.length > 0 && (
              <div className="chips">
                {chips.map((c) => (
                  <span key={`${c.key}:${c.value}`} className="chip">{c.label}
                    <button type="button" onClick={() => apply(removeChip(params, c))} aria-label={`Remove filter ${c.label}`}><X /></button>
                  </span>
                ))}
                <button type="button" className="btn btn-xs btn-ghost" onClick={() => apply(clearFilters(params))}>Clear all</button>
              </div>
            )}

            {error ? <LoadError title="We could not load properties" message={error} onRetry={() => setAttempt((n) => n + 1)} />
              : !result ? <SkeletonGrid count={6} cols="g-3" />
                : result.data.length === 0 && !loading ? (
                  <Empty icon={HomeIcon} title="No properties match these filters"
                         action={<button type="button" className="btn btn-dark" onClick={() => apply(clearFilters(params))}>Clear filters</button>}>
                    Try a wider budget, fewer filters or a nearby locality.
                  </Empty>
                ) : (
                  <>
                    {/* the previous results stay, dimmed, while the next ones load */}
                    <div className={`results ${view === 'grid' ? 'grid g-3' : 'stack'} ${loading ? 'busy' : ''}`} style={{ gap: 20 }} aria-busy={loading}>
                      {result.data.map((p) => <PropertyCard key={p.id} property={{ ...p, is_favorite: favourites.has(p.id) }} layout={view} />)}
                    </div>
                    <Pagination page={page} pages={result.pages} onChange={(n) => { set({ page: n }); document.getElementById('results')?.scrollIntoView(); }} />
                  </>
                )}
          </div>
        </div>
      </section>
      <CompareTray />
    </div>
  );
}
