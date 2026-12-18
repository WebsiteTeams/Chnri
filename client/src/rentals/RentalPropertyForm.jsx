import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import api, { errFields, errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import ImagePicker from '../components/ImagePicker.jsx';
import { Field, LoadError, Notice, PageLoader } from '../components/ui.jsx';
import { AMENITIES, PROPERTY_TYPES, SHARED_LIVING, toNumber } from '../utils/rental.js';

const BLANK = {
  name: '', type: 'pg', description: '', address: { line1: '', locality: '', city: '', state: '', pincode: '' },
  latitude: '', longitude: '', contact: { name: '', phone: '', email: '' }, amenities: [], images: [], details: {},
};

const fromProperty = (p) => ({
  ...BLANK, name: p.name, type: p.type, description: p.description, address: p.address, contact: p.contact, amenities: p.amenities, images: p.images,
  latitude: p.latitude ?? '', longitude: p.longitude ?? '',
  details: Object.fromEntries(Object.entries(p.details).map(([k, v]) => [k, v === null ? '' : String(v)])),
});

function payload(form) {
  const d = form.details;
  const details = SHARED_LIVING.includes(form.type)
    ? { gender_policy: d.gender_policy || null, food_included: d.food_included ? d.food_included === 'true' : null, gate_closing_time: d.gate_closing_time || null, notice_period_days: toNumber(d.notice_period_days) }
    : { total_units: toNumber(d.total_units), parking_slots: toNumber(d.parking_slots), notice_period_days: toNumber(d.notice_period_days) };
  return { ...form, latitude: toNumber(form.latitude), longitude: toNumber(form.longitude), details };
}

export default function RentalPropertyForm() {
  const { id } = useParams();
  const { org, reloadProperties } = useOutletContext();
  const toast = useToast();
  const nav = useNavigate();
  const [form, setForm] = useState(id ? null : BLANK);
  const [readOnly, setReadOnly] = useState(false);
  const [listings, setListings] = useState([]);
  const [listing, setListing] = useState('');
  const [amenity, setAmenity] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});

  useEffect(() => {
    if (id) {
      api.get(`/rentals/properties/${id}`).then((r) => {
        setReadOnly(!r.data.access.permissions.includes('property.edit') || r.data.data.archived);
        setForm(fromProperty(r.data.data));
      }).catch((e) => setError(errMsg(e)));
    }
    else if (org.permissions.includes('property.create')) api.get(`/rentals/organizations/${org.id}/listings`).then((r) => setListings(r.data.data)).catch(() => setListings([]));
  }, [id, org.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // the server refuses these too; this only avoids offering a form that cannot be saved
  if (!id && !org.permissions.includes('property.create')) return <Navigate to="/rentals/properties" replace />;
  if (readOnly) return <Navigate to={`/rentals/properties/${id}`} replace />;
  if (!form) return error ? <LoadError title="We could not load the property" message={error} /> : <PageLoader />;

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const within = (group, key) => (e) => setForm({ ...form, [group]: { ...form[group], [key]: e.target.value } });
  const input = (label, value, onChange, { error: problem, required, ...props } = {}) => (
    <Field label={label} required={required} error={problem}><input className={`input ${problem ? 'invalid' : ''}`} value={value ?? ''} onChange={onChange} {...props} /></Field>
  );
  const toggle = (name) => setForm({ ...form, amenities: form.amenities.includes(name) ? form.amenities.filter((a) => a !== name) : [...form.amenities, name] });
  const addAmenity = () => { const name = amenity.trim(); if (name && !form.amenities.includes(name)) toggle(name); setAmenity(''); };

  function prefill(value) {
    setListing(value);
    const l = listings.find((x) => x.id === value);
    if (l) setForm({ ...form, name: l.title.slice(0, 160), description: l.description.slice(0, 4000), address: l.address, latitude: l.latitude ?? '', longitude: l.longitude ?? '', amenities: l.amenities.slice(0, 60), images: l.images });
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setFields({});
    try {
      const body = payload(form);
      const { data } = id ? await api.put(`/rentals/properties/${id}`, body)
        : await api.post(`/rentals/organizations/${org.id}/properties`, { ...body, ...(listing ? { listing_id: listing } : {}) });
      toast.success(id ? 'Property saved' : 'Property added');
      reloadProperties();
      nav(`/rentals/properties/${data.data.id}`);
    } catch (err) {
      setError(errMsg(err));
      setFields(errFields(err));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally { setBusy(false); }
  }

  const shared = SHARED_LIVING.includes(form.type);
  const detail = (key, label, props) => input(label, form.details[key], within('details', key), { error: fields[`details.${key}`], ...props });
  const choice = (key, label, options) => (
    <Field label={label}><select className="select" value={form.details[key] || ''} onChange={within('details', key)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
  );

  return (
    <form className="stack rn-form" style={{ gap: 18 }} onSubmit={save} noValidate>
      <h2>{id ? 'Edit property' : 'Add property'}</h2>
      <Notice type="err">{error}</Notice>
      {!id && listings.length > 0 && (
        <section className="card card-p">
          <Field label="Start from one of your listings (optional)" hint="Copies its name, address, amenities and photos. The listing itself is not changed.">
            <select className="select" value={listing} onChange={(e) => prefill(e.target.value)}>
              <option value="">Start blank</option>
              {listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
            </select>
          </Field>
        </section>
      )}
      <section className="card card-p stack">
        <h3>Basics</h3>
        <div className="rn-two">
          {input('Property name', form.name, set('name'), { error: fields.name, required: true, maxLength: 160 })}
          <Field label="Property type" required error={fields.type}><select className="select" value={form.type} onChange={set('type')}>{PROPERTY_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
        </div>
        <Field label="Description" error={fields.description}><textarea className="textarea" rows={3} maxLength={4000} value={form.description} onChange={set('description')} /></Field>
        <div className="rn-three">
          {shared ? (
            <>
              {choice('gender_policy', 'Open to', [['', 'Not specified'], ['male', 'Men'], ['female', 'Women'], ['any', 'Anyone']])}
              {choice('food_included', 'Food included', [['', 'Not specified'], ['true', 'Yes'], ['false', 'No']])}
              {detail('gate_closing_time', 'Gate closing time', { type: 'time' })}
            </>
          ) : (
            <>
              {detail('total_units', 'Number of units', { type: 'number', min: 0 })}
              {detail('parking_slots', 'Parking slots', { type: 'number', min: 0 })}
            </>
          )}
          {detail('notice_period_days', 'Notice period (days)', { type: 'number', min: 0, max: 365 })}
        </div>
      </section>

      <section className="card card-p stack">
        <h3>Address and location</h3>
        {input('Street address', form.address.line1, within('address', 'line1'), { maxLength: 255 })}
        <div className="rn-two">
          {input('Locality', form.address.locality, within('address', 'locality'), { error: fields['address.locality'], required: true })}
          {input('City', form.address.city, within('address', 'city'), { error: fields['address.city'], required: true })}
          {input('State', form.address.state, within('address', 'state'))}
          {input('Pincode', form.address.pincode, within('address', 'pincode'), { error: fields['address.pincode'], inputMode: 'numeric', maxLength: 6 })}
          {input('Latitude', form.latitude, set('latitude'), { error: fields.latitude, type: 'number', step: 'any' })}
          {input('Longitude', form.longitude, set('longitude'), { error: fields.longitude, type: 'number', step: 'any' })}
        </div>
      </section>

      <section className="card card-p stack">
        <h3>Contact</h3>
        <div className="rn-three">
          {input('Contact person', form.contact.name, within('contact', 'name'))}
          {input('Phone', form.contact.phone, within('contact', 'phone'), { error: fields['contact.phone'], type: 'tel' })}
          {input('Email', form.contact.email, within('contact', 'email'), { error: fields['contact.email'], type: 'email' })}
        </div>
      </section>

      <section className="card card-p stack">
        <h3>Amenities</h3>
        <div className="rn-chips">
          {[...new Set([...AMENITIES, ...form.amenities])].map((a) => <button type="button" key={a} aria-pressed={form.amenities.includes(a)} onClick={() => toggle(a)}>{a}</button>)}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input className="input" placeholder="Another amenity" aria-label="Another amenity" maxLength={60} value={amenity} onChange={(e) => setAmenity(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addAmenity(); } }} />
          <button type="button" className="btn btn-outline btn-sm" onClick={addAmenity}>Add</button>
        </div>
      </section>

      <section className="card card-p stack">
        <h3>Photos</h3>
        <ImagePicker value={form.images} onChange={(images) => setForm((f) => ({ ...f, images }))} max={20} />
      </section>

      <div className="row" style={{ gap: 10 }}>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Add property'}</button>
        <Link className="btn btn-outline" to={id ? `/rentals/properties/${id}` : '/rentals/properties'}>Cancel</Link>
      </div>
    </form>
  );
}
