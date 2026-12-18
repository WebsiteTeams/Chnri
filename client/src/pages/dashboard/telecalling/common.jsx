import { TELECALLING_STATUS, DISPOSITION_LABEL, TRIGGER_LABEL, telecallingLabel } from '../../../utils/format.js';

export const StatusBadge = ({ status, trigger }) => (
  <span className={`badge ${TELECALLING_STATUS[status].cls}`}>{telecallingLabel(status, trigger)}</span>
);

export const TriggerBadge = ({ trigger }) => (trigger
  ? <span className={`badge ${trigger === 'USER_REJECTED' ? 'badge-red' : 'badge-amber'}`}>{TRIGGER_LABEL[trigger]}</span>
  : null);

export const dateTime = (value) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export const isPast = (value) => new Date(value).getTime() < Date.now();

const talkTime = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** What the telecaller recorded, then what Superfone reported. */
export function callOutcome(c) {
  let phone = null;
  if (c.confirmed) phone = c.answered === null ? 'Waiting for the result' : c.answered ? `Answered, ${talkTime(c.duration)}` : 'Not answered';
  else if (c.source === 'superfone') phone = 'Not confirmed by Superfone';
  // when both say the same thing, say it once: the phone system's wording, which has the talk time
  const same = (c.disposition === 'answered' && c.answered === true) || (c.disposition === 'no-answer' && c.answered === false);
  return [same ? null : DISPOSITION_LABEL[c.disposition], phone].filter(Boolean).join(' · ');
}
