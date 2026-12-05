import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, MapPin } from 'lucide-react';
import StatusBadge from '../common/StatusBadge';
import { statusConfig, STATUS_KEYS } from '../../utils/statusConfig';
import { filterUnits } from '../../utils/mapChecks';
import { formatArea, formatPrice } from '../../utils/format';

/** The shapes on screen, in step with the canvas: the selected one is marked
 *  and kept in view, and pointing at a row lights its shape. */
export default function PropertyListPanel({ items, dirtyIds = [], pendingIds = [], selectedId, hoveredId, onHover, onSelect, projectType }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('number');
  const list = useRef(null);
  const counts = useMemo(
    () => STATUS_KEYS.reduce((acc, key) => ({ ...acc, [key]: items.filter((i) => i.status === key && !i.isNew).length }), {}),
    [items]
  );
  const filtered = filterUnits(items, { search, status, sort });
  const noun = projectType === 'APARTMENT' ? 'flats' : 'plots';

  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-slate-200 p-4">
        <div className="grid grid-cols-4 gap-2 text-center">
          {STATUS_KEYS.map((key) => (
            <button key={key} type="button" aria-pressed={status === key} title={`Show only ${statusConfig[key].label.toLowerCase()}`}
                    onClick={() => setStatus(status === key ? '' : key)}
                    className={`rounded-lg border px-1 py-2 transition-colors ${status === key ? 'border-slate-400 bg-white' : 'border-transparent bg-slate-50 hover:bg-slate-100'}`}>
              <span className="block text-lg font-bold" style={{ color: statusConfig[key].color }}>{counts[key]}</span>
              <span className="block text-[11px] text-slate-500">{statusConfig[key].label}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="pm-input pl-9" aria-label={`Search ${noun}`} placeholder={`Search ${noun}…`} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="pm-input w-auto flex-none" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="number">1 → 9</option>
            <option value="number-desc">9 → 1</option>
            <option value="status">Status</option>
          </select>
        </div>
        <p className="text-xs text-slate-500" aria-live="polite">{filtered.length} of {items.length} {noun}</p>
      </div>

      <div ref={list} className="flex-1 overflow-y-auto" onMouseLeave={() => onHover?.(null)}>
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            <MapPin className="mx-auto mb-2 text-slate-300" />
            {items.length === 0 ? `No ${noun} mapped yet. Choose "Draw polygon" and click the corners on the image.` : (
              <>No {noun} match. <button type="button" className="font-semibold text-pm-600 underline" onClick={() => { setSearch(''); setStatus(''); }}>Clear</button></>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((item) => {
              const selected = item._id === selectedId;
              return (
                <li key={item._id}>
                  <button
                    type="button"
                    data-list-unit={item.propertyNumber}
                    aria-current={selected || undefined}
                    onClick={() => onSelect(item._id)}
                    onMouseEnter={() => onHover?.(item._id)}
                    onFocus={() => onHover?.(item._id)}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${selected ? 'bg-pm-100' : item._id === hoveredId ? 'bg-slate-100' : 'hover:bg-slate-50'}`}
                  >
                    <span className="h-8 w-1.5 flex-none rounded-full" style={{ background: statusConfig[item.status]?.color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-800">
                        {item.propertyNumber || 'Untitled'}
                        {item.isNew && <span className="ml-2 text-xs font-medium text-pm-600">new</span>}
                        {dirtyIds.includes(item._id) && <span className="ml-2 text-xs font-medium text-amber-700">shape edited</span>}
                        {pendingIds.includes(item._id) && <span className="ml-2 text-xs font-medium text-amber-700">details unsaved</span>}
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {[item.bhk, formatArea(item.area, item.areaUnit), item.price != null && formatPrice(item.price, item.priceType, { short: true })]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </span>
                    </span>
                    {!item.isNew && <StatusBadge status={item.status} />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
