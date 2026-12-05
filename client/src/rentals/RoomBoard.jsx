import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Empty, LoadError, SkeletonGrid } from '../components/ui.jsx';
import { Bed, Edit, Layers, Plus, Search } from '../components/Icons.jsx';
import { BED_STATUS, NO_FILTER, SHARING, filterBoard, sharingLabel } from '../utils/rental.js';
import { rupees } from '../utils/format.js';
import { BedDialog, BedsDialog, BulkDialog, FloorDialog, RoomDialog } from './BoardDialogs.jsx';
import AllocateDialog from './AllocateDialog.jsx';

/** The visual map of a property: floors, their rooms, and every bed. */
export default function RoomBoard({ propertyId, permissions, readOnly, onChanged, org, properties }) {
  const toast = useToast();
  const base = `/rentals/properties/${propertyId}`;
  const [floors, setFloors] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState(NO_FILTER);
  const [dialog, setDialog] = useState(null);

  const load = useCallback(() => api.get(`${base}/board`).then((r) => { setFloors(r.data.data); setError(''); }).catch((e) => setError(errMsg(e))), [base]);
  useEffect(() => { setFloors(null); load(); }, [load]);

  if (error && !floors) return <LoadError title="We could not load the rooms" message={error} onRetry={load} />;
  if (!floors) return <SkeletonGrid count={6} cols="g-3" />;

  const allowed = readOnly ? [] : permissions;
  const edit = allowed.includes('structure.edit');
  const close = () => setDialog(null);
  const done = async (message) => { toast.success(message); close(); await load(); onChanged?.(); };
  const shown = filterBoard(floors, filter);
  const select = (key, label, options) => (
    <select className="select" aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}>
      {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  );
  const shared = { base, onClose: close, onDone: done };
  // the dialog opens only where this organization's own switcher knows the property
  const canPlace = (bed) => (allowed.includes('booking.manage') || allowed.includes('tenant.manage')) && properties.some((p) => p.id === propertyId && p.status === 'active')
    && !bed.reservation && (bed.status === 'available' || (bed.status === 'occupied' && !!bed.occupant?.expected_move_out && allowed.includes('booking.manage')));

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row-between">
        <ul className="rn-legend">{Object.entries(BED_STATUS).map(([k, label]) => <li key={k}><i className={`rn-dot rn-${k}`} />{label}</li>)}</ul>
        {edit && (
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setDialog({ kind: 'floor' })}><Plus /> Add floor</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog({ kind: 'bulk' })}><Layers /> Bulk add</button>
          </div>
        )}
      </div>
      {floors.length > 0 && (
        <div className="rn-filters">
          <div className="input-icon rn-grow"><Search /><input className="input" type="search" placeholder="Room number" aria-label="Search room number" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} /></div>
          {select('sharing', 'Sharing', [['', 'Any sharing'], ...SHARING])}
          {select('ac', 'Air conditioning', [['', 'AC and non-AC'], ['true', 'AC'], ['false', 'Non-AC']])}
          {select('status', 'Bed status', [['', 'Any bed status'], ...Object.entries(BED_STATUS)])}
        </div>
      )}

      {floors.length === 0 ? (
        <Empty icon={Layers} title="No floors yet" action={edit ? <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'bulk' })}>Set up floors, rooms and beds</button> : null}>
          Floors hold rooms, and rooms hold beds.
        </Empty>
      ) : shown.length === 0 ? (
        <Empty icon={Search} title="No rooms match" action={<button type="button" className="btn btn-outline" onClick={() => setFilter(NO_FILTER)}>Clear filters</button>} />
      ) : shown.map((floor) => (
        <section key={floor.id} className="card card-p rn-floor" aria-label={floor.name}>
          <div className="row-between">
            <div>
              <h3>{floor.name} {floor.status === 'inactive' && <span className="badge badge-outline">Inactive</span>}</h3>
              <p className="tiny muted">{floor.room_count} room(s){floor.description && ` · ${floor.description}`}</p>
            </div>
            {edit && (
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn btn-sm btn-outline" onClick={() => setDialog({ kind: 'room', floorId: floor.id })}><Plus /> Room</button>
                <button type="button" className="btn btn-icon btn-ghost" aria-label={`Edit ${floor.name}`} onClick={() => setDialog({ kind: 'floor', floor })}><Edit /></button>
              </div>
            )}
          </div>
          {floor.rooms.length === 0 ? <p className="small muted">No rooms on this floor.</p> : (
            <div className="rn-rooms">
              {floor.rooms.map((room) => (
                <article key={room.id} className={`rn-room ${room.status === 'inactive' ? 'off' : ''}`} aria-label={`Room ${room.number}`}>
                  <div className="row-between">
                    <b>Room {room.number}</b>
                    {edit && <button type="button" className="btn btn-icon btn-ghost" aria-label={`Edit room ${room.number}`} onClick={() => setDialog({ kind: 'room', room })}><Edit /></button>}
                  </div>
                  <p className="tiny muted">{[sharingLabel(room.sharing), room.ac ? 'AC' : 'Non-AC', room.category, room.status === 'inactive' && 'Inactive'].filter(Boolean).join(' · ')}
                    {room.rent !== undefined && room.rent !== null && ` · ${rupees(room.rent)}`}</p>
                  <div className="rn-beds">
                    {room.beds.map((bed) => (
                      <button type="button" key={bed.id} className={`rn-bed rn-${bed.status} ${filter.status && filter.status !== bed.status ? 'dim' : ''}`}
                              aria-label={`Bed ${bed.number}, ${BED_STATUS[bed.status]}`} title={BED_STATUS[bed.status]} onClick={() => setDialog({ kind: 'bed', room, bed })}>
                        <Bed /><span>{bed.number}</span>
                      </button>
                    ))}
                    {edit && room.bed_count < room.capacity && <button type="button" className="rn-bed rn-add" aria-label={`Add beds to room ${room.number}`} onClick={() => setDialog({ kind: 'beds', room })}><Plus /></button>}
                  </div>
                  <p className="tiny muted">{room.bed_count} of {room.capacity} beds</p>
                </article>
              ))}
            </div>
          )}
        </section>
      ))}

      {dialog?.kind === 'floor' && <FloorDialog {...shared} floor={dialog.floor} nextNumber={floors.length ? Math.max(...floors.map((f) => f.number)) + 1 : 0} />}
      {dialog?.kind === 'room' && <RoomDialog {...shared} floors={floors} floorId={dialog.floorId} room={dialog.room} />}
      {dialog?.kind === 'beds' && <BedsDialog {...shared} room={dialog.room} />}
      {dialog?.kind === 'bed' && (
        <BedDialog {...shared} room={dialog.room} bed={dialog.bed} permissions={allowed} orgId={org.id}
                   onAllocate={canPlace(dialog.bed) ? () => setDialog({ kind: 'allocate', bed: dialog.bed }) : undefined} />
      )}
      {dialog?.kind === 'allocate' && (
        <AllocateDialog org={org} properties={properties} preset={{ propertyId, bedId: dialog.bed.id, from: dialog.bed.occupant?.expected_move_out }} mode={allowed.includes('booking.manage') ? 'book' : 'move'}
                        onClose={close} onDone={done} />
      )}
      {dialog?.kind === 'bulk' && <BulkDialog {...shared} />}
    </div>
  );
}
