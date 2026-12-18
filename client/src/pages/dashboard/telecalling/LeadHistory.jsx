import { dateTime } from './common.jsx';

const KIND = {
  enquiry: 'Enquiry', 'lister-note': 'Lister follow-up', rejection: 'Rejection', assignment: 'Assignment',
  note: 'Note', status: 'Status', call: 'Call', followup: 'Follow-up',
};

/** A lead's whole story, newest first. */
export default function LeadHistory({ events }) {
  if (!events.length) return <p className="small muted">Nothing recorded yet.</p>;
  return (
    <ol className="stack" style={{ gap: 12, listStyle: 'none', margin: 0, padding: 0 }}>
      {events.map((e) => (
        <li key={e.id} style={{ borderLeft: '2px solid var(--line)', paddingLeft: 12 }}>
          <div className="tiny strong muted">{KIND[e.type]}</div>
          <div className="small" style={{ overflowWrap: 'anywhere' }}>{e.text}</div>
          <div className="tiny muted">{e.by || 'System'} · {dateTime(e.at)}</div>
        </li>
      ))}
    </ol>
  );
}
