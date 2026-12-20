import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, LoadError, PageLoader } from '../../../components/ui.jsx';
import { Building, Home, Plus } from '../../../components/Icons.jsx';
import HeroBanners from './HeroBanners.jsx';

const SECTIONS = [
  { key: 'featured-projects', label: 'Featured projects', noun: 'project', path: 'project', icon: Building, rule: 'Only verified projects can be added.' },
  { key: 'trending-projects', label: 'Trending projects', noun: 'project', path: 'project', icon: Building, rule: 'Only verified projects can be added.' },
  { key: 'elite-properties', label: 'Elite properties', noun: 'property', path: 'property', icon: Home, rule: 'Only live listings can be added.' },
];

function Item({ section, item, children, note }) {
  return (
    <li className="home-pick">
      {item.coverImage ? <img src={item.coverImage} alt="" /> : <span className="home-pick-ph" />}
      <div className="home-pick-text">
        <Link to={`/${section.path}/${item.slug || item.id}`} className="strong">{item.name}</Link>
        <div className="tiny muted">{[item.locality, item.city, item.ownerName].filter(Boolean).join(' · ')}</div>
        {note}
      </div>
      <div className="row" style={{ gap: 6 }}>{children}</div>
    </li>
  );
}

export default function AdminHomePage() {
  const toast = useToast();
  const [tab, setTab] = useState(SECTIONS[0].key);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState('');
  const section = SECTIONS.find((s) => s.key === tab);

  const load = useCallback(() => {
    setError('');
    return api.get('/admin/home-page').then((r) => setData(r.data.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  // a slower, older search must not overwrite a newer one
  const search = useCallback((signal) => api.get(`/admin/home-page/${tab}/candidates`, { params: { q }, signal })
    .then((r) => setFound(r.data.data))
    .catch((e) => { if (!signal?.aborted) { setFound([]); toast.error(errMsg(e)); } }),
  [tab, q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(() => search(stop.signal), 250);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [search]);

  async function set(item, show) {
    setBusy(item.id);
    try {
      const r = await api.put(`/admin/home-page/${tab}/${item.id}`, { show });
      toast.success(r.data.message);
    } catch (e) {
      toast.error(errMsg(e));
    }
    await Promise.all([load(), search()]);
    setBusy('');
  }

  if (error) return <LoadError message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading the home page lists…" />;
  const { items, limit } = data[tab];
  const live = items.filter((i) => i.onHome).length;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between">
        <div>
          <h2>Home page</h2>
          <p className="muted small mt-1">Choose what visitors see on the home page. A section with nothing to show is hidden.</p>
        </div>
        <Link to="/" className="btn btn-outline">View home page</Link>
      </div>

      <HeroBanners />

      <div className="pills">
        {SECTIONS.map((s) => (
          <button key={s.key} type="button" className={`pill ${tab === s.key ? 'on' : ''}`} aria-pressed={tab === s.key}
                  onClick={() => { setTab(s.key); setQ(''); setFound(null); }}>
            {s.label} ({data[s.key].items.filter((i) => i.onHome).length})
          </button>
        ))}
      </div>

      <section className="card card-p" aria-label="Chosen">
        <h3>On the home page: {live} of {limit}</h3>
        <p className="tiny muted mt-1">Shown in this order, most recently added first.</p>
        {items.length === 0 ? (
          <Empty icon={section.icon} title={`No ${section.label.toLowerCase()} yet`}>Add one from the list below.</Empty>
        ) : (
          <ul className="home-picks mt-2">
            {items.map((item, i) => (
              <Item key={item.id} section={section} item={item}
                    note={item.hiddenReason && <span className="badge badge-amber mt-1">Hidden: {item.hiddenReason}</span>}>
                {i > 0 && item.hiddenReason !== 'Not public at the moment' && (
                  <button type="button" className="btn btn-xs btn-outline" disabled={!!busy} onClick={() => set(item, true)}>Move to front</button>
                )}
                <button type="button" className="btn btn-xs btn-danger" disabled={!!busy} onClick={() => set(item, false)}
                        aria-label={`Remove ${item.name}`}>Remove</button>
              </Item>
            ))}
          </ul>
        )}
      </section>

      <section className="card card-p" aria-label="Add">
        <h3>Add a {section.noun}</h3>
        <p className="tiny muted mt-1">{section.rule}</p>
        <input className="input mt-2" type="search" value={q} onChange={(e) => setQ(e.target.value)}
               placeholder="Search by name, locality or city" aria-label={`Search for a ${section.noun} to add`} />
        {found === null ? <p className="muted small mt-2">Searching…</p> : found.length === 0 ? (
          <p className="muted small mt-2">{q ? 'Nothing matches that search.' : 'Nothing else is available to add.'}</p>
        ) : (
          <ul className="home-picks mt-2">
            {found.map((item) => (
              <Item key={item.id} section={section} item={item}>
                <button type="button" className="btn btn-xs btn-primary" disabled={!!busy} onClick={() => set(item, true)}
                        aria-label={`Add ${item.name}`}><Plus /> Add</button>
              </Item>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
