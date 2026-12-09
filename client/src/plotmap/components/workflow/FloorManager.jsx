import { useState } from 'react';
import { Check, Layers, Pencil, PenTool, Plus, Trash2, X } from 'lucide-react';
import { TextInput } from '../common/FormControls';
import { EmptyState, Spinner } from '../common/Feedback';
import { statusConfig, STATUS_KEYS } from '../../utils/statusConfig';

// 0 -> "Ground Floor", 3 -> "Floor 3", -1 -> "Basement 1"
export const defaultFloorName = (n) => (n === 0 ? 'Ground Floor' : n < 0 ? `Basement ${-n}` : `Floor ${n}`);

/** Add one floor, or a run of them (e.g. Ground to 14) in one go. */
export function AddFloorsForm({ floors, totalFloors, onAdd, onCancel }) {
  const [tower, setTower] = useState('');
  const towerNames = [...new Set(floors.map((f) => f.tower).filter(Boolean))];
  // Floor numbers repeat across towers, so only this tower's floors count as taken.
  const used = floors.filter((f) => (f.tower || '') === tower.trim()).map((f) => f.floorNumber);
  const next = used.length ? Math.max(...used) + 1 : 0;
  const [from, setFrom] = useState(String(next));
  const [to, setTo] = useState(!used.length && totalFloors ? String(totalFloors) : '');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const first = Number(from);
  const last = to === '' ? first : Number(to);
  const single = last === first;

  const submit = async (e) => {
    e.preventDefault();
    if (from === '' || !Number.isInteger(first) || !Number.isInteger(last)) return setError('Enter whole floor numbers (0 = ground floor)');
    if (last < first) return setError('"Up to" must not be lower than the first floor number');
    if (last - first >= 100) return setError('Add at most 100 floors at a time');
    const list = [];
    for (let n = first; n <= last; n++) {
      if (used.includes(n)) return setError(`Floor number ${n} already exists`);
      list.push({ floorNumber: n, floorName: single && name.trim() ? name.trim() : defaultFloorName(n), tower: tower.trim() });
    }
    setSaving(true);
    try {
      await onAdd(list);
      setFrom(String(last + 1));
      setTo('');
      setName('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4 p-5" noValidate>
      <p className="text-sm text-slate-600">
        Floors are only names here — all of them are mapped on the building&apos;s one image.
      </p>
      <TextInput label="Tower / block (optional)" name="tower" value={tower} maxLength={60} list="floor-towers"
                 onChange={(e) => {
                   const v = e.target.value;
                   const taken = floors.filter((f) => (f.tower || '') === v.trim()).map((f) => f.floorNumber);
                   setTower(v); setError(''); setFrom(String(taken.length ? Math.max(...taken) + 1 : 0));
                 }} placeholder="e.g. Tower A"
                 hint="Leave empty for a single building. Floor numbers can repeat in different towers." />
      <datalist id="floor-towers">{towerNames.map((t) => <option key={t} value={t} />)}</datalist>
      <div className="grid grid-cols-2 gap-3">
        <TextInput label="Floor number" name="from" type="number" step="1" required value={from}
                   onChange={(e) => { setFrom(e.target.value); setError(''); }} hint="0 = ground floor" />
        <TextInput label="Up to (optional)" name="to" type="number" step="1" value={to}
                   onChange={(e) => { setTo(e.target.value); setError(''); }} hint="Adds every floor in between" />
      </div>
      {single && (
        <TextInput label="Floor name" name="name" value={name} onChange={(e) => setName(e.target.value)}
                   placeholder={Number.isInteger(first) ? defaultFloorName(first) : 'Floor name'} maxLength={60} />
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && <button type="button" className="pm-btn-secondary" onClick={onCancel}>Close</button>}
        <button type="submit" className="pm-btn-primary" disabled={saving}>
          {saving ? <Spinner size={16} /> : <Plus size={16} />}
          {single ? 'Add floor' : `Add ${Number.isInteger(last - first) && last >= first ? last - first + 1 : ''} floors`}
        </button>
      </div>
    </form>
  );
}

function FloorRow({ floor, active, onOpen, onRename, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(floor.floorName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const total = floor.stats?.total || 0;

  const save = async (e) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) { setError('Enter a floor name'); return; }
    if (clean === floor.floorName) { setEditing(false); return; }
    setSaving(true);
    try {
      await onRename(floor, clean);
      setEditing(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 transition-colors ${active ? 'bg-pm-50' : ''}`} data-floor={floor.floorName}>
      {editing ? (
        <form className="flex min-w-0 flex-1 flex-wrap items-center gap-2" onSubmit={save}>
          <input className="pm-input min-w-0 flex-1" aria-label="Floor name" value={name} maxLength={60} autoFocus
                 onChange={(e) => { setName(e.target.value); setError(''); }}
                 onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); } }} />
          <button type="submit" className="pm-btn-primary h-10 w-10 !p-0" disabled={saving} aria-label="Save floor name">
            {saving ? <Spinner size={16} /> : <Check size={16} />}
          </button>
          <button type="button" className="pm-btn-ghost h-10 w-10 !p-0" onClick={() => setEditing(false)} aria-label="Cancel rename"><X size={16} /></button>
          {error && <p className="w-full text-xs text-red-600" role="alert">{error}</p>}
        </form>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{floor.tower ? `${floor.tower} · ` : ''}{floor.floorName}</p>
            <p className="flex flex-wrap items-center gap-x-2.5 text-xs text-slate-500">
              <span>{total ? `${total} flat${total === 1 ? '' : 's'} mapped` : 'Not mapped yet'}</span>
              {STATUS_KEYS.filter((k) => floor.stats?.[k]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: statusConfig[k].color }} />
                  {floor.stats[k]} {statusConfig[k].label.toLowerCase()}
                </span>
              ))}
            </p>
          </div>
          <div className="flex flex-none items-center gap-1">
            {onOpen && (
              <button type="button" className="pm-btn-secondary px-3 py-2 text-xs" onClick={() => onOpen(floor)}>
                <PenTool size={14} /> Map
              </button>
            )}
            <button type="button" className="pm-btn-ghost h-10 w-10 !p-0" onClick={() => { setName(floor.floorName); setError(''); setEditing(true); }}
                    aria-label={`Rename ${floor.floorName}`} title="Rename"><Pencil size={15} /></button>
            <button type="button" className="pm-btn-ghost h-10 w-10 !p-0 text-red-600 hover:bg-red-50" onClick={() => onDelete(floor)}
                    aria-label={`Delete ${floor.floorName}`} title="Delete"><Trash2 size={15} /></button>
          </div>
        </>
      )}
    </li>
  );
}

/** The floors of a building, in floor-number order (the order is the number). */
export default function FloorManager({ floors, totalFloors, activeId, onAdd, onRename, onDelete, onOpen }) {
  const [adding, setAdding] = useState(false);
  const showForm = adding || !floors.length;

  return (
    <div>
      {!floors.length ? (
        <div className="p-4 pb-0">
          <EmptyState icon={Layers} title="No floors yet" message="Add the building's floors, then draw each floor's flats on the same image." />
        </div>
      ) : (
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
          {floors.map((f) => <FloorRow key={f._id} floor={f} active={f._id === activeId} onOpen={onOpen} onRename={onRename} onDelete={onDelete} />)}
        </ul>
      )}
      {showForm ? (
        <div className="pm-enter border-t border-slate-100">
          <AddFloorsForm key={floors.length ? 'more' : 'first'} floors={floors} totalFloors={totalFloors}
                         onAdd={async (list) => { await onAdd(list); setAdding(false); }}
                         onCancel={floors.length ? () => setAdding(false) : undefined} />
        </div>
      ) : (
        <div className="border-t border-slate-100 p-3">
          <button type="button" className="pm-btn-secondary w-full" onClick={() => setAdding(true)}><Plus size={16} /> Add floors</button>
        </div>
      )}
    </div>
  );
}
