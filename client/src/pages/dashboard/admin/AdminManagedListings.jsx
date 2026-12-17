import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, LoadError, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import { Home, Search } from '../../../components/Icons.jsx';
import TelecallingTabs from './TelecallingTabs.jsx';

const PAGE_SIZE = 20;

export default function AdminManagedListings() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState({ type: 'property', q: '', managed: false });
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => api
    .get('/telecalling/listings', { params: { page, limit: PAGE_SIZE, type: query.type, q: query.q || undefined, managed: query.managed ? '1' : undefined } })
    .then((r) => { setRows(r.data.data); setTotal(r.data.meta.total); setError(''); })
    .catch((e) => setError(errMsg(e))), [page, query]);
  useEffect(() => { load(); }, [load]);

  const change = (patch) => { setPage(1); setQuery((q) => ({ ...q, ...patch })); };

  async function toggle(row) {
    setBusy(row.id);
    try {
      const { data } = await api.put(`/telecalling/listings/${query.type}/${row.id}`, { rni_managed: !row.rni_managed });
      setRows((all) => all.map((r) => (r.id === row.id ? data.data : r)));
      toast.success(data.data.rni_managed ? 'New enquiries will go to your telecallers' : 'New enquiries will no longer go to your telecallers');
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(''); }
  }

  if (error && rows === null) return <LoadError title="We could not load the listings" message={error} onRetry={load} />;
  if (rows === null) return <PageLoader label="Loading listings…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <TelecallingTabs />
      <div>
        <h2>Managed listings</h2>
        <p className="muted small mt-1">
          Switch on the listings RNI handles. Enquiries made from then on reach your telecallers; earlier enquiries are not moved.
          The advertiser still receives every enquiry as before.
        </p>
      </div>
      {error && <Notice type="err">{error}</Notice>}

      <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); change({ q: search.trim() }); }}>
        <select className="input" style={{ width: 'auto' }} aria-label="Listing type" value={query.type} onChange={(e) => change({ type: e.target.value })}>
          <option value="property">Properties</option>
          <option value="project">Projects</option>
        </select>
        <div className="input-icon" style={{ flex: 1, minWidth: 200 }}>
          <Search />
          <input className="input" aria-label="Search listings" placeholder="Search by title, area or advertiser" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <button className="btn btn-outline">Search</button>
        <label className="checkline">
          <input type="checkbox" checked={query.managed} onChange={(e) => change({ managed: e.target.checked })} /> Only managed
        </label>
      </form>

      {rows.length === 0 ? (
        <Empty icon={Home} title="No listings match">Try a different search.</Empty>
      ) : (
        <div className="card table-wrap">
          <table className="tbl">
            <thead><tr><th>Listing</th><th>Advertiser</th><th>Status</th><th>RNI-managed</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><div className="nm">{r.title}</div><div className="tiny muted">{r.place}</div></td>
                  <td className="small">{r.owner_name || <span className="muted">Unknown</span>}</td>
                  <td className="small">{r.status}</td>
                  <td>
                    <label className="checkline">
                      <input type="checkbox" role="switch" aria-label={`RNI manages ${r.title}`} checked={r.rni_managed}
                             disabled={busy === r.id} onChange={() => toggle(r)} />
                      {r.rni_managed ? 'On' : 'Off'}
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pages={Math.ceil(total / PAGE_SIZE)} onChange={setPage} />
    </div>
  );
}
