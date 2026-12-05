import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Empty, LoadError, Modal, PageLoader } from '../ui.jsx';
import UnitForm from './UnitForm.jsx';
import { UNIT_STATES, filterUnits, unitAmount } from '../../utils/bulkImport.js';
import { rupees } from '../../utils/format.js';

const NO_FILTER = { bhk: '', floor: '', availability: '', minPrice: '', maxPrice: '', minArea: '', maxArea: '' };
const stateOf = (key) => UNIT_STATES.find(([k]) => k === key) || UNIT_STATES[0];
const unique = (list) => [...new Set(list.filter((v) => v !== null && v !== undefined))].sort((a, b) => a - b);

function View({ unit, sale }) {
  const rows = [['Unit type', unit.unit_type], ['BHK', unit.bhk], ['Bathrooms', unit.bathrooms], ['Balconies', unit.balconies], ['Floor', unit.floor_no], ['Total floors', unit.total_floors],
    ['Area', `${unit.built_up_area} ${unit.area_unit}`], ['Facing', unit.facing], [sale ? 'Price' : 'Monthly rent', unitAmount(unit, sale ? 'sale' : 'rent') && rupees(unitAmount(unit, sale ? 'sale' : 'rent'))],
    ['Advance', unit.advance && rupees(unit.advance)], ['Maintenance', unit.maintenance && rupees(unit.maintenance)], ['Availability', stateOf(unit.availability)[1]], ['Amenities', unit.amenities.join(', ')]];
  return (
    <div className="stack">
      <dl className="facts-list">{rows.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {unit.description && <p className="small" style={{ whiteSpace: 'pre-line' }}>{unit.description}</p>}
      {unit.images.length > 0 && <div className="review-images">{unit.images.map((i) => <a key={i.url} href={i.url} target="_blank" rel="noopener noreferrer"><img src={i.url} alt={i.caption || `Unit ${unit.unit_number}`} loading="lazy" /></a>)}</div>}
    </div>
  );
}

/** The units of one building: totals, filters, table and, for those allowed,
 *  adding, editing, deleting and bulk changes. */
export default function UnitsManager({ propertyId, onLoaded }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState(NO_FILTER);
  const [picked, setPicked] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { kind: 'add' | 'edit' | 'view' | 'delete' | 'bulk', unit }
  const [bulk, setBulk] = useState({ availability: '', amount: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.get(`/properties/${propertyId}/units`)
    .then((r) => { setData(r.data); setError(''); onLoaded?.(r.data); })
    .catch((e) => setError(errMsg(e))), [propertyId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setData(null); setPicked(new Set()); load(); }, [load]);

  const purpose = data?.property.purpose;
  const shown = useMemo(() => (data ? filterUnits(data.data, filter, purpose) : []), [data, filter, purpose]);
  if (error && !data) return <LoadError title="We could not load the units" message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading units…" />;

  const sale = purpose === 'sale';
  const url = `/properties/${propertyId}/units`;
  const edit = data.can_edit;
  const chosen = data.data.filter((u) => picked.has(u.id));
  const allShown = shown.length > 0 && shown.every((u) => picked.has(u.id));
  const close = () => setDialog(null);
  const set = (key) => (e) => setFilter({ ...filter, [key]: e.target.value });
  const pick = (id) => setPicked((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });

  async function run(work, done) {
    setBusy(true);
    try { await work(); toast.success(done); close(); await load(); return true; } catch (e) { toast.error(errMsg(e)); return false; } finally { setBusy(false); }
  }
  async function save(body) {
    if (dialog.kind === 'edit') await api.put(`${url}/${dialog.unit.id}`, body); else await api.post(url, body);
    toast.success(dialog.kind === 'edit' ? 'Unit saved' : 'Unit added');
    close();
    await load();
  }
  const applyBulk = () => run(async () => {
    await api.post(`${url}/bulk`, {
      ids: chosen.map((u) => u.id),
      ...(bulk.availability ? { availability: bulk.availability } : {}),
      ...(bulk.amount ? { [sale ? 'price' : 'rent']: Number(bulk.amount) } : {}),
    });
    setBulk({ availability: '', amount: '' });
    setPicked(new Set());
  }, `${chosen.length} unit(s) updated`);

  return (
    <div className="stack bi-enter" style={{ gap: 16 }}>
      <div className="bi-cards">
        {[['', 'Total', 'total'], ...UNIT_STATES.map(([k, label]) => [k, label, k])].map(([k, label, count]) => (
          <button key={count} type="button" className={`card bi-card pick ${filter.availability === k ? 'on' : ''}`} data-card={label} aria-pressed={filter.availability === k} onClick={() => setFilter({ ...filter, availability: k })}>
            <b>{data.summary[count]}</b><span>{label}</span>
          </button>
        ))}
      </div>

      <section className="card card-p">
        <div className="bi-filters">
          <select className="select" aria-label="Filter by BHK" value={filter.bhk} onChange={set('bhk')}><option value="">All BHK</option>{unique(data.data.map((u) => u.bhk)).map((b) => <option key={b} value={b}>{b} BHK</option>)}</select>
          <select className="select" aria-label="Filter by floor" value={filter.floor} onChange={set('floor')}><option value="">All floors</option>{unique(data.data.map((u) => u.floor_no)).map((f) => <option key={f} value={String(f)}>Floor {f}</option>)}</select>
          <select className="select" aria-label="Filter by availability" value={filter.availability} onChange={set('availability')}><option value="">Any availability</option>{UNIT_STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input className="input" type="number" min="0" placeholder={sale ? 'Min price' : 'Min rent'} aria-label="Minimum price" value={filter.minPrice} onChange={set('minPrice')} />
          <input className="input" type="number" min="0" placeholder={sale ? 'Max price' : 'Max rent'} aria-label="Maximum price" value={filter.maxPrice} onChange={set('maxPrice')} />
          <input className="input" type="number" min="0" placeholder="Min area" aria-label="Minimum area" value={filter.minArea} onChange={set('minArea')} />
          <input className="input" type="number" min="0" placeholder="Max area" aria-label="Maximum area" value={filter.maxArea} onChange={set('maxArea')} />
        </div>
        <div className="row-between mt-2">
          <span className="tiny muted">{shown.length} of {data.data.length} units</span>
          <div className="row wrap">
            {Object.values(filter).some(Boolean) && <button type="button" className="btn btn-xs btn-ghost" onClick={() => setFilter(NO_FILTER)}>Clear filters</button>}
            {edit && data.supported && <button type="button" className="btn btn-xs btn-primary" onClick={() => setDialog({ kind: 'add' })}>Add unit</button>}
          </div>
        </div>

        {edit && chosen.length > 0 && (
          <div className="bi-bulk mt-2 bi-enter" data-bulk>
            <b className="small">{chosen.length} selected</b>
            <select className="select" aria-label="Bulk availability" value={bulk.availability} onChange={(e) => setBulk({ ...bulk, availability: e.target.value })}><option value="">Availability: keep</option>{UNIT_STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <input className="input" type="number" min="1" aria-label="Bulk price" placeholder={sale ? 'New price (keep if empty)' : 'New rent (keep if empty)'} value={bulk.amount} onChange={(e) => setBulk({ ...bulk, amount: e.target.value })} />
            <button type="button" className="btn btn-xs btn-dark" disabled={busy || (!bulk.availability && !bulk.amount)} onClick={() => setDialog({ kind: 'bulk' })}>Apply</button>
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => setPicked(new Set())}>Clear</button>
          </div>
        )}

        {!data.data.length ? (
          <div className="mt-2"><Empty title="No units yet">{data.supported ? 'Add flats one at a time, or import them from Excel.' : 'Units apply to apartment listings.'}</Empty></div>
        ) : (
          <div className="table-wrap mt-2">
            <table className="tbl bi-tbl">
              <thead>
                <tr>
                  {edit && <th><input type="checkbox" aria-label="Select all shown units" checked={allShown} onChange={() => setPicked(allShown ? new Set() : new Set(shown.map((u) => u.id)))} /></th>}
                  <th>Unit No</th><th>BHK</th><th>Floor</th><th>Area</th><th>Facing</th><th>{sale ? 'Price' : 'Rent'}</th><th>Availability</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id} data-unit={u.unit_number}>
                    {edit && <td><input type="checkbox" aria-label={`Select unit ${u.unit_number}`} checked={picked.has(u.id)} onChange={() => pick(u.id)} /></td>}
                    <td className="strong">{u.unit_number}</td><td>{u.bhk}</td><td>{u.floor_no ?? '—'}</td>
                    <td className="nowrap">{u.built_up_area} {u.area_unit}</td><td>{u.facing || '—'}</td>
                    <td className="nowrap">{unitAmount(u, purpose) ? rupees(unitAmount(u, purpose)) : '—'}</td>
                    <td>
                      {edit ? (
                        <select className="select bi-state" aria-label={`Availability of unit ${u.unit_number}`} value={u.availability} disabled={busy}
                                onChange={(e) => run(() => api.put(`${url}/${u.id}`, { availability: e.target.value }), 'Availability updated')}>
                          {UNIT_STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                        </select>
                      ) : <span className={`badge ${stateOf(u.availability)[2]}`}>{stateOf(u.availability)[1]}</span>}
                    </td>
                    <td>
                      <div className="row" style={{ gap: 4 }}>
                        <button type="button" className="btn btn-xs btn-ghost" onClick={() => setDialog({ kind: 'view', unit: u })}>View</button>
                        {edit && <button type="button" className="btn btn-xs btn-outline" onClick={() => setDialog({ kind: 'edit', unit: u })}>Edit</button>}
                        {edit && <button type="button" className="btn btn-xs btn-danger" onClick={() => setDialog({ kind: 'delete', unit: u })}>Delete</button>}
                      </div>
                    </td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={9} className="center muted">No units match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {dialog && (dialog.kind === 'add' || dialog.kind === 'edit') && (
        <div className="bi-wide">
          <Modal title={dialog.kind === 'add' ? 'Add unit' : `Edit unit ${dialog.unit.unit_number}`} onClose={close}>
            <UnitForm unit={dialog.unit} property={data.property} onSave={save} onCancel={close} />
          </Modal>
        </div>
      )}
      {dialog?.kind === 'view' && <Modal title={`Unit ${dialog.unit.unit_number}`} onClose={close}><View unit={dialog.unit} sale={sale} /></Modal>}
      {(dialog?.kind === 'delete' || dialog?.kind === 'bulk') && (
        <Modal title={dialog.kind === 'delete' ? `Delete unit ${dialog.unit.unit_number}?` : `Update ${chosen.length} units?`} onClose={close}
               footer={(
                 <>
                   <button type="button" className="btn btn-outline" onClick={close}>Cancel</button>
                   {dialog.kind === 'delete'
                     ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => run(() => api.delete(`${url}/${dialog.unit.id}`), 'Unit deleted')}>Delete unit</button>
                     : <button type="button" className="btn btn-primary" disabled={busy} onClick={applyBulk}>Update units</button>}
                 </>
               )}>
          <p className="small">{dialog.kind === 'delete' ? 'The unit and its details are removed. This cannot be undone.'
            : [bulk.availability && `Availability becomes “${stateOf(bulk.availability)[1]}”.`, bulk.amount && `${sale ? 'Price' : 'Rent'} becomes ${rupees(bulk.amount)}.`].filter(Boolean).join(' ')}</p>
        </Modal>
      )}
    </div>
  );
}
