import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, Pagination, PageLoader } from '../../../components/ui.jsx';
import { AUCTION_STATUS, PUBLICATION_STATUS, VERIFICATION_STATUS, dateTime, dayOnly } from '../../../utils/bankAuction.js';
import { money, timeAgo } from '../../../utils/format.js';
import { Building } from '../../../components/Icons.jsx';

const TABS = [
  ['overview', 'Overview'], ['all', 'All submissions'], ['pending', 'Pending verification'], ['under_review', 'Under review'], ['bank_official', 'Bank official verification'],
  ['correction', 'Correction required'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['published', 'Published'], ['upcoming', 'Upcoming auctions'],
  ['live', 'Live auctions'], ['completed', 'Completed'], ['expired', 'Expired'], ['cancelled', 'Cancelled'], ['suspended', 'Suspended'], ['history', 'Verification history'],
];
const STATS = [
  ['total', 'Total submissions', 'all'], ['pending', 'Pending verification', 'pending'], ['underReview', 'Under review', 'under_review'], ['officialsPending', 'Bank officials to verify', 'bank_official'],
  ['approved', 'Approved listings', 'approved'], ['published', 'Published listings', 'published'], ['rejected', 'Rejected listings', 'rejected'],
  ['upcoming', 'Upcoming auctions', 'upcoming'], ['live', 'Live auctions', 'live'], ['completed', 'Completed auctions', 'completed'], ['expired', 'Expired auctions', 'expired'],
];
const Badge = ({ set, value }) => { const [label, cls] = set[value] || [value, 'badge-outline']; return <span className={`badge ${cls}`}>{label}</span>; };

/** /dashboard/admin/bank-auctions: the reviewer's queues, counts and history. */
export default function AdminBankAuctions() {
  const [params, setParams] = useSearchParams();
  const imported = params.get('imported') === '1';
  const tab = params.get('tab') || (imported ? 'all' : 'overview');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [q, setQ] = useState(params.get('q') || '');
  const [stats, setStats] = useState(null);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    if (tab === 'overview') { api.get('/admin/bank-auctions/overview').then((r) => setStats(r.data.data)).catch((e) => setError(errMsg(e))); return; }
    setRows(null);
    const url = tab === 'history' ? '/admin/bank-auctions/history' : '/admin/bank-auctions';
    api.get(url, { params: { tab, page, limit: 15, q: params.get('q') || undefined, imported: imported ? '1' : undefined } }).then((r) => setRows(r.data)).catch((e) => setError(errMsg(e)));
  }, [tab, page, params]);
  useEffect(() => { load(); }, [load]);

  const go = (next) => setParams({ ...next, ...(imported ? { imported: '1' } : {}) });

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div>
          <h2>Bank auction properties</h2>
          <p className="muted small mt-1">Verify submitters and listings, then publish. Nothing reaches the public site without approval here.</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Link to="/dashboard/admin/bank-auction-imports" className="btn btn-outline">Bulk imports</Link>
          <Link to="/dashboard/admin/subscriptions" className="btn btn-outline">Plans and subscriptions</Link>
        </div>
      </div>

      <div className="pills" role="tablist" aria-label="Sections">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={`pill ${tab === k ? 'on' : ''}`} onClick={() => go({ tab: k })}>{label}</button>)}
      </div>

      {error ? <LoadError message={error} onRetry={load} /> : tab === 'overview' ? (
        !stats ? <PageLoader label="Loading the overview…" /> : (
          <div className="grid g-4 ba-stat-grid">
            {STATS.map(([key, label, target]) => (
              <button key={key} className="card card-p ba-stat" onClick={() => go({ tab: target === 'all' ? 'pending' : target })}>
                <strong>{stats[key] ?? 0}</strong><span>{label}</span>
              </button>
            ))}
          </div>
        )
      ) : rows === null ? <PageLoader label="Loading…" /> : (
        <>
          {tab !== 'history' && (
            <form className="row" style={{ gap: 8 }} role="search" onSubmit={(e) => { e.preventDefault(); go({ tab, ...(q ? { q } : {}) }); }}>
              <input className="input" style={{ maxWidth: 360 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, bank, city or reference" aria-label="Search listings" />
              <button className="btn btn-outline">Search</button>
              <label className="row small" style={{ gap: 6, alignItems: 'center' }}>
                <input type="checkbox" checked={imported} onChange={(e) => setParams({ tab, ...(e.target.checked ? { imported: '1' } : {}) })} /> Imported only
              </label>
            </form>
          )}
          {rows.data.length === 0 ? <Empty icon={Building} title="Nothing here" /> : tab === 'history' ? (
            <div className="card table-wrap">
              <table className="tbl">
                <thead><tr><th>When</th><th>Listing</th><th>Action</th><th>By</th><th>Note</th></tr></thead>
                <tbody>{rows.data.map((h) => (
                  <tr key={h.id}>
                    <td className="small nowrap">{dateTime(h.at)}</td>
                    <td>{h.listingId ? <Link to={`/dashboard/admin/bank-auctions/${h.listingId}`} className="strong">{h.title}</Link> : h.title}<div className="tiny muted">{h.bank}</div></td>
                    <td><span className="badge badge-outline">{h.action.replace(/_/g, ' ').toLowerCase()}</span></td>
                    <td className="small">{h.actor ? `${h.actor.name} (${h.actor.role})` : 'System'}</td>
                    <td className="small">{h.note || '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : (
            <div className="card table-wrap">
              <table className="tbl">
                <thead><tr><th>Listing</th><th>Submitted by</th><th>Reserve</th><th>Auction</th><th>Status</th><th>Waiting</th><th /></tr></thead>
                <tbody>{rows.data.map((l) => (
                  <tr key={l.id}>
                    <td><div className="nm clamp-2">{l.title} {l.imported && <span className="badge badge-blue" title={l.importReference}>Imported</span>}</div><div className="tiny muted">{[l.bankName, l.city, l.referenceNumber].filter(Boolean).join(' · ')}</div></td>
                    <td className="small">{l.submittedBy?.name || '—'}<div className="tiny muted">{(l.submitterType || '').replace('_', ' ').toLowerCase()}</div></td>
                    <td className="strong nowrap">{l.reservePrice ? money(l.reservePrice) : '—'}</td>
                    <td className="small nowrap">{dayOnly(l.auctionDate)}</td>
                    <td><div className="row wrap" style={{ gap: 4 }}><Badge set={VERIFICATION_STATUS} value={l.verificationStatus} /><Badge set={PUBLICATION_STATUS} value={l.publicationStatus} />{l.verificationStatus === 'APPROVED' && <Badge set={AUCTION_STATUS} value={l.auctionStatus} />}</div></td>
                    <td className="muted small nowrap">{l.submittedAt ? timeAgo(l.submittedAt) : '—'}</td>
                    <td><Link to={`/dashboard/admin/bank-auctions/${l.id}`} className="btn btn-xs btn-primary">Review</Link></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <Pagination page={rows.page} pages={rows.pages} onChange={(n) => go({ tab, page: String(n), ...(params.get('q') ? { q: params.get('q') } : {}) })} />
        </>
      )}
    </div>
  );
}
