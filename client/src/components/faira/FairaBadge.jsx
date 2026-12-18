import { Award } from '../Icons.jsx';
import { STATUS } from '../../utils/faira.js';

/** The public "FAIRA VERIFIED MEMBER" mark. Pass the `faira_member` object the API
 *  returns — it is only ever present for a verified member. Renders nothing otherwise. */
export default function FairaBadge({ member, compact = false, showRole = true, className = '' }) {
  if (!member?.verified) return null;
  const detail = showRole ? [member.designation, member.board_affiliation].filter(Boolean).join(' · ') : '';
  return (
    <span className={`faira-badge ${compact ? 'faira-badge-sm' : ''} ${className}`.trim()} title="Membership manually verified by RNI">
      <Award aria-hidden="true" />
      <span className="faira-badge-txt">
        <b>FAIRA VERIFIED MEMBER</b>
        {!compact && detail && <small>{detail}</small>}
      </span>
    </span>
  );
}

export function FairaStatusBadge({ status }) {
  const s = STATUS[status] || STATUS.not_member;
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}
