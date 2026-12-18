import { useState } from 'react';
import { Empty, LoadError, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import { TELECALLING_STATUS } from '../../../utils/format.js';
import LeadRow from './LeadRow.jsx';
import LeadFilters from './LeadFilters.jsx';
import { Inbox, Search } from '../../../components/Icons.jsx';
import useList from './useList.js';

export default function MyLeads() {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ q: '', status: '', trigger: '', from: '', to: '' });
  const { rows, total, error, page, pages, setPage, load } = useList('/telecalling/me/leads', {
    q: filters.q || undefined, status: filters.status || undefined, trigger: filters.trigger || undefined,
    from: filters.from || undefined, to: filters.to || undefined,
  });
  const filter = (patch) => { setPage(1); setFilters((f) => ({ ...f, ...patch })); };
  const filtered = Object.values(filters).some(Boolean);

  if (error && rows === null) return <LoadError title="We could not load your leads" message={error} onRetry={load} />;
  if (rows === null) return <PageLoader label="Loading your leads…" />;

  return (
    <div className="stack" style={{ gap: 14 }}>
      <h2>My leads ({total})</h2>
      {error && <Notice type="err">{error}</Notice>}
      <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); filter({ q: search.trim() }); }}>
        <div className="input-icon" style={{ flex: 1, minWidth: 180 }}>
          <Search />
          <input className="input" aria-label="Search my leads" placeholder="Search by name, phone or lead ID" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input" style={{ width: 'auto' }} aria-label="Lead status" value={filters.status} onChange={(e) => filter({ status: e.target.value })}>
          <option value="">All statuses</option>
          {Object.entries(TELECALLING_STATUS).filter(([key]) => key !== 'new').map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
        </select>
        <LeadFilters filters={filters} onChange={filter} />
        <button className="btn btn-outline">Search</button>
      </form>

      {rows.length === 0 ? (
        <Empty icon={Inbox} title={filtered ? 'No leads match' : 'No leads assigned yet'}>
          {filtered ? 'Try a different search or status.' : 'Leads your administrator assigns to you appear here.'}
        </Empty>
      ) : rows.map((lead) => <LeadRow key={lead.id} lead={lead} />)}
      <Pagination page={page} pages={pages} onChange={setPage} />
    </div>
  );
}
