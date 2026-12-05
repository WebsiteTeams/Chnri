import { useMemo, useState } from 'react';
import { Eye, MapPin, Pencil, Search, Trash2 } from 'lucide-react';
import { EmptyState, Spinner } from '../common/Feedback';
import { statusConfig, STATUS_KEYS } from '../../utils/statusConfig';
import { filterUnits, missingDetails } from '../../utils/mapChecks';
import { formatArea, formatPrice } from '../../utils/format';

const PAGE = 50;

/** The status of one unit, changed in place. */
function QuickStatus({ unit, busy, onChange }) {
  return (
    <span className="relative inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-1 pl-2.5 pr-1">
      {busy ? <Spinner size={12} /> : <span className="h-2 w-2 rounded-full" style={{ background: statusConfig[unit.status]?.color }} />}
      <select className="cursor-pointer bg-transparent py-0.5 pr-1 text-xs font-semibold text-slate-700 outline-none" value={unit.status} disabled={busy}
              aria-label={`Availability of ${unit.propertyNumber}`} onChange={(e) => onChange(e.target.value)}>
        {STATUS_KEYS.map((k) => <option key={k} value={k}>{statusConfig[k].label}</option>)}
      </select>
    </span>
  );
}

/** Every mapped plot or flat, with search, filters and bulk availability. */
export default function UnitManager({ units, floors, isApartment, busyIds = [], onStatus, onEdit, onView, onDelete, onStart }) {
  const [filter, setFilter] = useState({ search: '', floorId: '', status: '', sort: 'number' });
  const [chosen, setChosen] = useState([]);
  const [shown, setShown] = useState(PAGE);
  const noun = isApartment ? 'flat' : 'plot';
  const found = useMemo(() => filterUnits(units, filter), [units, filter]);
  const picked = found.filter((u) => chosen.includes(u._id));
  const set = (key) => (e) => { setFilter((f) => ({ ...f, [key]: e.target.value })); setShown(PAGE); };
  const toggle = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const floorName = (u) => floors.find((f) => String(f._id) === String(u.floorId))?.floorName;

  if (!units.length) {
    return (
      <div className="p-4">
        <EmptyState icon={MapPin} title={`No ${noun}s mapped yet`} message={`Open the editor, choose Draw and click the corners of a ${noun} on your image.`}
                    action={onStart && <button type="button" className="pm-btn-primary" onClick={onStart}>Start mapping</button>} />
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
        <div className="relative min-w-[160px] flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="pm-input pl-9" aria-label={`Search ${noun}s`} placeholder={`Search ${noun}s…`} value={filter.search} onChange={set('search')} />
        </div>
        {isApartment && (
          <select className="pm-input w-auto" aria-label="Filter by floor" value={filter.floorId} onChange={set('floorId')}>
            <option value="">All floors</option>
            {floors.map((f) => <option key={f._id} value={f._id}>{f.floorName}</option>)}
          </select>
        )}
        <select className="pm-input w-auto" aria-label="Filter by availability" value={filter.status} onChange={set('status')}>
          <option value="">Any availability</option>
          {STATUS_KEYS.map((k) => <option key={k} value={k}>{statusConfig[k].label}</option>)}
        </select>
        <select className="pm-input w-auto" aria-label="Sort" value={filter.sort} onChange={set('sort')}>
          <option value="number">Number, ascending</option>
          <option value="number-desc">Number, descending</option>
          <option value="status">By availability</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-3 px-4 py-2 text-xs text-slate-500">
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-pm-600" checked={found.length > 0 && picked.length === found.length}
                 onChange={(e) => setChosen(e.target.checked ? found.map((u) => u._id) : [])} />
          Select all
        </label>
        <span aria-live="polite" data-unit-count>{found.length} of {units.length} {noun}s</span>
        {picked.length > 0 && (
          <label className="pm-enter ml-auto inline-flex items-center gap-2 font-semibold text-slate-700">
            {picked.length} selected
            <select className="pm-input w-auto py-1.5 text-xs" aria-label="Set availability of selected" value=""
                    onChange={async (e) => { if (e.target.value && (await onStatus(picked, e.target.value))) setChosen([]); }}>
              <option value="">Set availability…</option>
              {STATUS_KEYS.map((k) => <option key={k} value={k}>{statusConfig[k].label}</option>)}
            </select>
          </label>
        )}
      </div>

      {!found.length ? (
        <div className="px-4 py-10 text-center text-sm text-slate-500">
          No {noun}s match. <button type="button" className="font-semibold text-pm-600 underline" onClick={() => setFilter({ search: '', floorId: '', status: '', sort: filter.sort })}>Clear filters</button>
        </div>
      ) : (
        <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto border-t border-slate-100">
          {found.slice(0, shown).map((u) => {
            const missing = missingDetails(u, isApartment);
            return (
              <li key={u._id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 hover:bg-slate-50" data-unit={u.propertyNumber}>
                <input type="checkbox" className="h-4 w-4 accent-pm-600" aria-label={`Select ${u.propertyNumber}`} checked={chosen.includes(u._id)} onChange={() => toggle(u._id)} />
                <div className="min-w-[130px] flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {u.propertyNumber}{u.name && <span className="ml-1.5 font-normal text-slate-500">{u.name}</span>}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {[floorName(u), u.bhk, formatArea(u.area, u.areaUnit), formatPrice(u.price, u.priceType, { short: true })].filter(Boolean).join(' · ')}
                  </p>
                  {missing.length > 0 && <p className="text-xs text-amber-700">Missing: {missing.join(', ')}</p>}
                </div>
                <QuickStatus unit={u} busy={busyIds.includes(u._id)} onChange={(status) => onStatus([u], status)} />
                <div className="ml-auto flex gap-1">
                  <button type="button" className="pm-btn-ghost h-10 w-10 !p-0" onClick={() => onView(u)} aria-label={`View ${u.propertyNumber} on the map`} title="View on map"><Eye size={16} /></button>
                  <button type="button" className="pm-btn-ghost h-10 w-10 !p-0" onClick={() => onEdit(u)} aria-label={`Edit ${u.propertyNumber}`} title="Edit details"><Pencil size={15} /></button>
                  <button type="button" className="pm-btn-ghost h-10 w-10 !p-0 text-red-600 hover:bg-red-50" onClick={() => onDelete(u)} aria-label={`Delete ${u.propertyNumber}`} title="Delete"><Trash2 size={15} /></button>
                </div>
              </li>
            );
          })}
          {found.length > shown && (
            <li className="p-3 text-center"><button type="button" className="pm-btn-secondary" onClick={() => setShown((n) => n + PAGE)}>Show more ({found.length - shown})</button></li>
          )}
        </ul>
      )}
    </div>
  );
}
