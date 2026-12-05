import { useState } from 'react';
import { errFields, errMsg } from '../../api/client.js';
import ImagePicker from '../ImagePicker.jsx';
import { Field, Notice } from '../ui.jsx';
import { UNIT_STATES } from '../../utils/bulkImport.js';

const FIELDS = ['unit_number', 'unit_type', 'bhk', 'bathrooms', 'balconies', 'floor_no', 'total_floors', 'built_up_area', 'area_unit', 'facing', 'price', 'rent', 'advance', 'maintenance', 'availability', 'description'];

const initial = (unit, property) => ({
  ...Object.fromEntries(FIELDS.map((k) => [k, unit?.[k] ?? ''])),
  area_unit: unit?.area_unit || property.area_unit || 'sqft',
  availability: unit?.availability || 'available',
  amenities: (unit?.amenities || []).join(', '),
});

export default function UnitForm({ unit, property, onSave, onCancel }) {
  const sale = property.purpose === 'sale';
  const [v, setV] = useState(() => initial(unit, property));
  const [images, setImages] = useState(() => (unit?.images || []).map((i) => i.url));
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(''); setErrors({});
    const body = {
      ...v,
      amenities: v.amenities.split(',').map((s) => s.trim()).filter(Boolean),
      // pictures kept from before keep their captions
      images: images.map((url) => unit?.images.find((i) => i.url === url) || { url }),
    };
    if (!unit) for (const k of FIELDS) if (body[k] === '') delete body[k];
    try { await onSave(body); } catch (err) { setError(errMsg(err)); setErrors(errFields(err)); setBusy(false); }
  }

  const input = (key, label, props = {}, required = false) => (
    <Field label={label} required={required} error={errors[key]}>
      <input className={`input ${errors[key] ? 'invalid' : ''}`} aria-label={label} required={required} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} {...props} />
    </Field>
  );
  const number = { type: 'number', min: 0, step: 'any', inputMode: 'decimal' };

  return (
    <form onSubmit={submit} className="stack">
      <div className="bi-form">
        {input('unit_number', 'Unit number', { maxLength: 40 }, true)}
        {input('unit_type', 'Unit type', { maxLength: 60, placeholder: 'Flat, Penthouse…' })}
        {input('bhk', 'BHK', { type: 'number', min: 0, max: 20 }, true)}
        {input('bathrooms', 'Bathrooms', { type: 'number', min: 0, max: 20 })}
        {input('balconies', 'Balconies', { type: 'number', min: 0, max: 20 })}
        {input('floor_no', 'Floor', { type: 'number', min: -5, max: 200 })}
        {input('total_floors', 'Total floors', { type: 'number', min: 0, max: 200 })}
        {input('built_up_area', 'Built-up area', number, true)}
        <Field label="Area unit">
          <select className="select" aria-label="Area unit" value={v.area_unit} onChange={(e) => setV({ ...v, area_unit: e.target.value })}>
            {['sqft', 'sqyd', 'cent', 'acre', 'sqm'].map((u) => <option key={u}>{u}</option>)}
          </select>
        </Field>
        {input('facing', 'Facing', { maxLength: 30 })}
        {sale ? input('price', 'Expected price (₹)', number, true) : input('rent', 'Monthly rent (₹)', number, true)}
        {input('advance', 'Advance (₹)', number)}
        {input('maintenance', 'Maintenance (₹)', number)}
        <Field label="Availability">
          <select className="select" aria-label="Availability" value={v.availability} onChange={(e) => setV({ ...v, availability: e.target.value })}>
            {UNIT_STATES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Description" error={errors.description}>
        <textarea className="textarea" rows={3} maxLength={2000} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </Field>
      {input('amenities', 'Unit amenities (comma separated)')}
      <div><div className="small strong mb-1">Unit pictures</div><ImagePicker value={images} onChange={setImages} max={20} /></div>
      {error && <Notice type="err">{error}</Notice>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : unit ? 'Save unit' : 'Add unit'}</button>
      </div>
    </form>
  );
}
