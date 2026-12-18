import { Link } from 'react-router-dom';
import { Empty, LoadError, PageLoader, Pagination } from '../../../components/ui.jsx';
import { Inbox } from '../../../components/Icons.jsx';
import { dateTime, callOutcome } from './common.jsx';
import useList from './useList.js';

export default function Calls() {
  const { rows, total, error, page, pages, setPage, load } = useList('/telecalling/me/calls');

  if (error) return <LoadError title="We could not load your calls" message={error} onRetry={load} />;
  if (rows === null) return <PageLoader label="Loading your calls…" />;

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div>
        <h2>My calls ({total})</h2>
        <p className="muted small mt-1">Calls you recorded or made with Superfone.</p>
      </div>
      {rows.length === 0 ? <Empty icon={Inbox} title="No calls recorded">Call or record a call from a lead.</Empty> : (
        <div className="card table-wrap">
          <table className="tbl tbl-stack">
            <thead><tr><th>When</th><th>Customer</th><th>Outcome</th><th>Note</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="small nowrap">{dateTime(c.called_at)}</td>
                  <td>
                    {c.lead
                      ? <Link to={`/dashboard/telecalling/leads/${c.lead.id}`} className="nm">{c.lead.name || 'Lead'}</Link>
                      : <span className="nm">Unknown caller</span>}
                    <div className="tiny muted">{c.lead?.phone || c.customer_phone}</div>
                  </td>
                  <td className="small">{callOutcome(c)}</td>
                  <td className="small muted">{c.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pages={pages} onChange={setPage} />
    </div>
  );
}
