import { TELECALLING_STATUS, DISPOSITION_LABEL } from '../../../utils/format.js';

export const StatusBadge = ({ status }) => (
  <span className={`badge ${TELECALLING_STATUS[status].cls}`}>{TELECALLING_STATUS[status].label}</span>
);

export const dateTime = (value) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export const isPast = (value) => new Date(value).getTime() < Date.now();

const talkTime = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** What the telecaller recorded, then what Superfone reported. */
export function callOutcome(c) {
  let phone = null;
  if (c.confirmed) phone = c.answered === null ? 'Waiting for the result' : c.answered ? `Answered, ${talkTime(c.duration)}` : 'Not answered';
  else if (c.source === 'superfone') phone = 'Not confirmed by Superfone';
  return [DISPOSITION_LABEL[c.disposition], phone].filter(Boolean).join(' · ');
}
