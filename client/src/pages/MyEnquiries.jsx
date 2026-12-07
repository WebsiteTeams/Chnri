import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { Empty, LoadError, PageLoader, Pagination } from '../components/ui.jsx';
import { timeAgo } from '../utils/format.js';
import { Inbox, Search } from '../components/Icons.jsx';

// What the lister's pipeline stage means to the person who asked.
const STATUS = {
  new: { label: 'Sent', cls: 'badge-blue', hint: 'Waiting for the advertiser to respond' },
  contacted: { label: 'Advertiser contacted you', cls: 'badge-amber', hint: 'They have been in touch' },
  'visit-scheduled': { label: 'Visit scheduled', cls: 'badge-gold', hint: 'A site visit is on the calendar' },
  nurturing: { label: 'In discussion', cls: 'badge-navy', hint: 'The advertiser is following up' },
  negotiation: { label: 'In negotiation', cls: 'badge-brand', hint: 'Terms are being discussed' },
  booked: { label: 'Booked', cls: 'badge-green', hint: 'This one went ahead' },
  closed: { label: 'Booked', cls: 'badge-green', hint: 'This one went ahead' },
  lost: { label: 'Not going ahead', cls: 'badge-red', hint: 'The advertiser closed this enquiry' },
};
const FILTERS = [['', 'All'], ['new', 'Sent'], ['contacted', 'Contacted'], ['visit-scheduled', 'Visit scheduled'],
  ['nurturing', 'In discussion'], ['negotiation', 'Negotiation'], ['booked', 'Booked'], ['lost', 'Not going ahead']];
const SOURCE = { property: 'Property', project: 'Project', service: 'Service', 'bank-auction': 'Bank auction', contact: 'General' };

function aboutOf(l) {
  if (l.property_id) return { to: `/property/${l.property_slug || l.property_id}`, title: l.property_title };
  if (l.project_id) return { to: l.project_slug ? `/project/${l.project_slug}` : null, title: l.project_name };
  if (l.service_id) return { to: `/service/${l.service_id}`, title: l.service_title };
  if (l.bank_auction_id) return { to: null, title: l.bank_auction_title };
  return { to: null, title: 'General enquiry' };
}

/**
 * What the signed-in buyer has asked about. One row per listing (asking again
 * adds to the same enquiry), with where it stands, a status filter and pages.
 */
export default function MyEnquiries() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const page = Math.max(1, parseInt(params.get('page'), 10) || 1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError('');
    api.get('/leads', { params: { page, limit: 10, ...(status ? { status } : {}) } })
      .then((r) => live && setData(r.data))
      // only buyers have a sent-enquiries list; for anyone else the page is simply empty
      .catch((e) => live && (e?.response?.status === 403
        ? setData({ data: [], page: 1, pages: 1, total: 0, notBuyer: true })
        : setError(errMsg(e, 'Could not load your enquiries'))));
    return () => { live = false; };
  }, [status, page, attempt]);

  const go = (next) => {
    const q = { ...(status ? { status } : {}), ...next };
    if (!q.status) delete q.status;
    if (!q.page || q.page === '1') delete q.page;
    setParams(q);
  };

  if (error && !data) return <div className="container section-sm"><LoadError title="We could not load your enquiries" message={error} onRetry={() => setAttempt((n) => n + 1)} /></div>;
  if (!data) return <PageLoader label="Loading your enquiries…" />;

  const rows = data.data;
  return (
    <div className="container section-sm">
      <div className="stack" style={{ gap: 20 }}>
        <div>
          <h2>My enquiries</h2>
          <p className="muted small mt-1">
            {data.total} enquir{data.total === 1 ? 'y' : 'ies'}{status ? ` · ${STATUS[status]?.label || status}` : ''}
          </p>
        </div>

        {data.notBuyer && (
          <p className="small muted">Enquiries people send about your listings are in your <Link to="/dashboard/leads" className="strong">dashboard leads</Link>.</p>
        )}

        <div className="pills">
          {FILTERS.map(([k, label]) => (
            <button key={k || 'all'} className={`pill ${status === k ? 'on' : ''}`} onClick={() => go({ status: k, page: '1' })}>{label}</button>
          ))}
        </div>

        {rows.length === 0 ? (
          <Empty icon={Inbox} title={status ? 'No enquiries in this status' : 'No enquiries sent yet'}
                 action={status
                   ? <button className="btn btn-outline" onClick={() => go({ status: '', page: '1' })}>Show all</button>
                   : <Link to="/properties" className="btn btn-primary"><Search /> Browse properties</Link>}>
            When you enquire about a property, project or service, it shows up here with its status.
          </Empty>
        ) : (
          <div className="card table-wrap">
            <table className="tbl">
              <thead>
                <tr><th>Interested in</th><th>Status</th><th>Last sent</th></tr>
              </thead>
              <tbody>
                {rows.map((l) => {
                  const meta = STATUS[l.status] || { label: l.status, cls: 'badge-outline' };
                  const about = aboutOf(l);
                  return (
                    <tr key={l.id}>
                      <td className="small clamp-2" style={{ maxWidth: 360 }}>
                        {about.to ? <Link to={about.to} className="strong">{about.title}</Link> : <span className="strong">{about.title || 'Listing'}</span>}
                        <div className="tiny muted">
                          {SOURCE[l.source] || 'Enquiry'}
                          {l.enquiry_count > 1 ? ` · asked ${l.enquiry_count} times` : ''}
                        </div>
                      </td>
                      <td><span className={`badge ${meta.cls}`} title={meta.hint}>{meta.label}</span></td>
                      <td className="muted small nowrap">{timeAgo(l.created_at || l.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination page={data.page} pages={data.pages} onChange={(n) => { go({ page: String(n) }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
      </div>
    </div>
  );
}
