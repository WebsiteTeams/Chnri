import { Link } from 'react-router-dom';
import { ENQUIRY_TYPE } from '../../../utils/format.js';
import { StatusBadge, TriggerBadge, dateTime, isPast } from './common.jsx';

/** One lead in a telecaller's list. */
export default function LeadRow({ lead }) {
  const who = lead.original_user;
  return (
    <Link to={`/dashboard/telecalling/leads/${lead.id}`} className="card card-p stack" style={{ gap: 6, color: 'inherit', textDecoration: 'none' }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span><span className="strong">{lead.name}</span> <span className="tiny muted">{lead.code}</span></span>
        <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <TriggerBadge trigger={lead.trigger} />
          <StatusBadge status={lead.status} trigger={lead.trigger} />
        </span>
      </div>
      <span className="small">{lead.phone} · {ENQUIRY_TYPE[lead.source]} · {lead.about || 'General enquiry'}</span>
      {who && <span className="tiny muted">Originally with {who.name} ({who.role})</span>}
      {lead.rejection_reason && <span className="small">Rejected: {lead.rejection_reason}</span>}
      <span className="tiny muted">
        Received {dateTime(lead.received_at)}{lead.assigned_at ? ` · Assigned ${dateTime(lead.assigned_at)}` : ''}
      </span>
      {lead.next_follow_up_at && (
        <span className={`tiny ${isPast(lead.next_follow_up_at) ? 'strong' : 'muted'}`}>
          {isPast(lead.next_follow_up_at) ? 'Follow-up overdue: ' : 'Follow-up: '}{dateTime(lead.next_follow_up_at)}
        </span>
      )}
    </Link>
  );
}
