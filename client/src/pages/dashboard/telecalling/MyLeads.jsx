import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, LoadError, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import { TELECALLING_STATUS } from '../../../utils/format.js';
import { Inbox, Search } from '../../../components/Icons.jsx';
import { StatusBadge, dateTime, isPast } from './common.jsx';
import useList from './useList.js';

export default function MyLeads() {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ q: '', status: '' });
  const { rows, total, error, page, pages, setPage, load } = useList('/telecalling/me/leads', {
    q: filters.q || undefined, status: filters.status || undefined,
  });
  const filter = (patch) => { setPage(1); setFilters((f) => ({ ...f, ...patch })); };
  const filtered = !!(filters.q || filters.status);

  if (error && rows === null) return <LoadError title="We could not load your leads" message={error} onRetry={load} />;
  if (rows === null) return <PageLoader label="Loading your leads…" />;

  return (
    <div className="stack" style={{ gap: 14 }}>
      <h2>My leads ({total})</h2>
      {error && <Notice type="err">{error}</Notice>}
      <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); filter({ q: search.trim() }); }}>
        <div className="input-icon" style={{ flex: 1, minWidth: 180 }}>
          <Search />
          <input className="input" aria-label="Search my leads" placeholder="Search by name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input" style={{ width: 'auto' }} aria-label="Lead status" value={filters.status} onChange={(e) => filter({ status: e.target.value })}>
          <option value="">All statuses</option>
          {Object.entries(TELECALLING_STATUS).filter(([key]) => key !== 'new').map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
        </select>
        <button className="btn btn-outline">Search</button>
      </form>

      {rows.length === 0 ? (
        <Empty icon={Inbox} title={filtered ? 'No leads match' : 'No leads assigned yet'}>
          {filtered ? 'Try a different search or status.' : 'Leads your administrator assigns to you appear here.'}
        </Empty>
      ) : rows.map((lead) => (
        <Link key={lead.id} to={`/dashboard/telecalling/leads/${lead.id}`} className="card card-p stack" style={{ gap: 6, color: 'inherit', textDecoration: 'none' }}>
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="strong">{lead.name}</span>
            <StatusBadge status={lead.status} />
          </div>
          <span className="small">{lead.phone} · {lead.about || 'General enquiry'}</span>
          {lead.next_follow_up_at && (
            <span className={`tiny ${isPast(lead.next_follow_up_at) ? 'strong' : 'muted'}`}>
              {isPast(lead.next_follow_up_at) ? 'Follow-up overdue: ' : 'Follow-up: '}{dateTime(lead.next_follow_up_at)}
            </span>
          )}
        </Link>
      ))}
      <Pagination page={page} pages={pages} onChange={setPage} />
    </div>
  );
}
