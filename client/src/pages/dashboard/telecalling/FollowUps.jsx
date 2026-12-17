import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, LoadError, PageLoader, Pagination } from '../../../components/ui.jsx';
import { Clock } from '../../../components/Icons.jsx';
import { dateTime } from './common.jsx';
import useList from './useList.js';

const VIEWS = [['overdue', 'Overdue'], ['today', 'Later today'], ['upcoming', 'Upcoming'], ['done', 'Closed']];

export default function FollowUps() {
  const [view, setView] = useState('overdue');
  const { rows, error, page, pages, setPage, load } = useList('/telecalling/me/followups', { view });

  return (
    <div className="stack" style={{ gap: 14 }}>
      <h2>Follow-ups</h2>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Which follow-ups">
        {VIEWS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={view === key} className={`btn btn-sm ${view === key ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => { setPage(1); setView(key); }}>
            {label}
          </button>
        ))}
      </div>
      {error && <LoadError title="We could not load your follow-ups" message={error} onRetry={load} />}
      {!error && rows === null && <PageLoader label="Loading follow-ups…" />}
      {!error && rows?.length === 0 && <Empty icon={Clock} title="Nothing here">Schedule a follow-up from a lead.</Empty>}
      {!error && rows?.map((f) => (
        <Link key={f.id} to={`/dashboard/telecalling/leads/${f.lead.id}`} className="card card-p stack" style={{ gap: 4, color: 'inherit', textDecoration: 'none' }}>
          <span className="strong">{f.lead.name}</span>
          <span className="small">{f.lead.phone} · {dateTime(f.due_at)}{view === 'done' ? ` · ${f.state}` : ''}</span>
          {f.note && <span className="small muted">{f.note}</span>}
        </Link>
      ))}
      <Pagination page={page} pages={pages} onChange={setPage} />
    </div>
  );
}
