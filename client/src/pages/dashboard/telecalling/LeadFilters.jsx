import { TRIGGER_LABEL } from '../../../utils/format.js';

/** Trigger and "reached the queue between" filters. `onChange` takes a patch. */
export default function LeadFilters({ filters, onChange }) {
  return (
    <>
      <select className="input" style={{ width: 'auto' }} aria-label="Trigger source" value={filters.trigger}
              onChange={(e) => onChange({ trigger: e.target.value })}>
        <option value="">All sources</option>
        <option value="ENQUIRY">New enquiry</option>
        {Object.entries(TRIGGER_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      {[['from', 'From'], ['to', 'To']].map(([key, label]) => (
        <label key={key} className="row small" style={{ gap: 4 }}>
          {label}
          <input type="date" className="input" style={{ width: 'auto' }} value={filters[key]} onChange={(e) => onChange({ [key]: e.target.value })} />
        </label>
      ))}
    </>
  );
}
