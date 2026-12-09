import { X } from 'lucide-react';
import { EMPTY_FILTERS, activeFilterCount } from '../../utils/mapFilters';

const Field = ({ label, children }) => (
  <label className="flex min-w-0 flex-col gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
    {label}
    {children}
  </label>
);

/**
 * Buyer filters for the map: number search, price, size, facing and type.
 * Shapes that do not match step back on the map; nothing is hidden or removed.
 */
export default function MapFilters({ filters, onChange, options, matched, total, noun, onFind }) {
  const set = (key) => (e) => onChange({ ...filters, [key]: e.target.value });
  const num = (key) => ({ type: 'number', min: 0, inputMode: 'numeric', value: filters[key], onChange: set(key), className: 'pm-input py-1.5 text-sm normal-case' });
  const n = activeFilterCount(filters);

  return (
    <form
      data-map-filters
      aria-label={`Filter ${noun}s`}
      onSubmit={(e) => { e.preventDefault(); onFind?.(); }}
      className="flex-none space-y-3 border-b border-slate-200 bg-slate-50 px-4 py-3"
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Field label={`${noun} number`}>
          <input className="pm-input py-1.5 text-sm normal-case" placeholder="e.g. 12" value={filters.number} onChange={set('number')} aria-label={`Search by ${noun.toLowerCase()} number`} />
        </Field>
        <Field label="Price from (₹)"><input aria-label="Minimum price" placeholder="Any" {...num('priceMin')} /></Field>
        <Field label="Price to (₹)"><input aria-label="Maximum price" placeholder="Any" {...num('priceMax')} /></Field>
        <Field label="Size from (sq.ft)"><input aria-label="Minimum size" placeholder="Any" {...num('areaMin')} /></Field>
        <Field label="Size to (sq.ft)"><input aria-label="Maximum size" placeholder="Any" {...num('areaMax')} /></Field>
        <Field label="Facing">
          <select className="pm-input py-1.5 text-sm normal-case" aria-label="Facing" value={filters.facing} onChange={set('facing')}>
            <option value="">Any</option>
            {options.facings.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </Field>
        <Field label="Type">
          <select className="pm-input py-1.5 text-sm normal-case" aria-label="Type" value={filters.type} onChange={set('type')}>
            <option value="">Any</option>
            {options.kinds.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
        <span role="status" data-filter-count>{n ? `${matched} of ${total} ${noun.toLowerCase()}${total === 1 ? '' : 's'} match` : `${total} ${noun.toLowerCase()}${total === 1 ? '' : 's'}`}</span>
        {n > 0 && (
          <button type="button" className="inline-flex items-center gap-1 font-semibold text-pm-600 hover:underline" onClick={() => onChange(EMPTY_FILTERS)}>
            <X size={13} /> Clear filters
          </button>
        )}
        {n > 0 && matched === 0 && <span className="text-amber-700">Nothing matches — try widening the range.</span>}
      </div>
      {/* Enter in any box jumps to the first match; a form with several fields needs a submit button for that. */}
      <button type="submit" className="sr-only" tabIndex={-1}>Find first match</button>
    </form>
  );
}
