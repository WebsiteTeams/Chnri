import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api, { errMsg, errFields } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import ImagePicker from '../../components/ImagePicker.jsx';
import ServiceSite from '../../service-site/ServiceSite.jsx';
import { Field, LoadError, Notice, PageLoader } from '../../components/ui.jsx';
import { CITIES, rupees } from '../../utils/format.js';
import { OFFERING_BLANK, toForm, toPayload, previewSite, brandColours } from '../../utils/serviceSite.js';
import { ChevronLeft, Eye, Plus, Trash, X } from '../../components/Icons.jsx';

const PRICE_UNITS = ['starting', 'per home', 'per property', 'per visit', 'per deed', 'per sq.ft', 'per project', 'free consultation'];

export default function ServiceForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const editing = !!id;

  const [f, setF] = useState(OFFERING_BLANK);
  const [saved, setSaved] = useState(null);
  const [options, setOptions] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const [preview, setPreview] = useState(false);

  const load = useCallback(() => {
    setLoadError(''); setOptions(null);
    Promise.all([
      api.get('/services/mine/options').then((r) => r.data.data),
      editing ? api.get(`/services/mine/${id}`).then((r) => r.data.data) : null,
    ]).then(([o, s]) => {
      setSaved(s);
      setF(s ? toForm(s) : { ...OFFERING_BLANK, category: o.categories.length === 1 ? o.categories[0] : '' });
      setOptions(o);
    }).catch((e) => setLoadError(errMsg(e, 'Could not load this service')));
  }, [editing, id]);
  useEffect(load, [load]);

  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const put = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const nested = (group, k) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((p) => ({ ...p, [group]: { ...p[group], [k]: value } }));
  };

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(''); setErrors({});
    try {
      if (editing) await api.put(`/services/${id}`, toPayload(f));
      else await api.post('/services', toPayload(f));
      toast.success(f.status === 'active' ? 'Saved and published' : 'Saved. It stays private until you activate it.');
      nav('/dashboard/services');
    } catch (err) {
      setError(errMsg(err)); setErrors(errFields(err));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally { setBusy(false); }
  }

  if (loadError) return <LoadError message={loadError} onRetry={load} />;
  if (!options) return <PageLoader label="Loading service…" />;

  const categories = f.category && !options.categories.includes(f.category) ? [f.category, ...options.categories] : options.categories;

  return (
    <form onSubmit={submit} className="stack" style={{ gap: 18 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2>{editing ? 'Edit service' : 'Add a service'}</h2>
          <p className="muted small mt-1">Everything here appears on this service&apos;s own page. Leave a section empty and the page leaves it out.</p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => nav(-1)}><ChevronLeft /> Back</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setPreview(true)}><Eye /> Preview</button>
        </div>
      </div>

      {error && <Notice type="err">{error}</Notice>}
      {!options.can_publish && <Notice type="info">{options.reason}</Notice>}

      <section className="form-sec card">
        <h3>The service</h3>
        <div className="form-grid">
          <Field label="Service title" required error={errors.title} className="full">
            <input className={`input ${errors.title ? 'invalid' : ''}`} value={f.title} onChange={set('title')} minLength={5} maxLength={180} placeholder="e.g. Turnkey home interiors for 2 and 3 BHK" required />
          </Field>
          <Field label="Category" required error={errors.category} hint="Limited to what your profession may offer">
            <select className={`select ${errors.category ? 'invalid' : ''}`} value={f.category} onChange={set('category')} required>
              <option value="">Select category</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="City">
            <select className="select" value={f.city} onChange={set('city')}>
              <option value="">No city</option>
              {[...new Set([...CITIES, ...(f.city ? [f.city] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Tagline" error={errors.tagline} className="full" hint="One line under the title">
            <input className="input" value={f.tagline} onChange={set('tagline')} maxLength={160} />
          </Field>
          <Field label="Full description" error={errors.description} className="full">
            <textarea className="textarea" rows={6} value={f.description} onChange={set('description')} maxLength={4000} placeholder="What the customer gets, how long it takes and what is not included." />
          </Field>
          <Field label="Publication">
            <select className="select" value={f.status} onChange={set('status')}>
              <option value="active">Published</option>
              <option value="inactive">Inactive (private)</option>
            </select>
          </Field>
        </div>
      </section>

      <section className="form-sec card">
        <h3>Pricing</h3>
        <div className="form-grid">
          <Field label="Starting price (₹)" error={errors.price_from} hint={f.price_from ? rupees(f.price_from) : 'Blank shows “On request”'}>
            <input className="input" value={f.price_from} inputMode="numeric" onChange={(e) => put('price_from', e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Field label="Price unit">
            <select className="select" value={f.price_unit} onChange={set('price_unit')}>
              <option value="">None</option>
              {[...new Set([...PRICE_UNITS, ...(f.price_unit ? [f.price_unit] : [])])].map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="About the price" className="full" error={errors.pricing_note}>
            <textarea className="textarea" rows={3} value={f.pricing_note} onChange={set('pricing_note')} maxLength={1000} placeholder="What changes the price, taxes, what a quote needs." />
          </Field>
        </div>
      </section>

      <section className="form-sec card">
        <h3>Images and brand</h3>
        <div className="form-grid">
          <div className="full"><Field label="Cover image"><ImagePicker max={1} value={f.cover_image ? [f.cover_image] : []} onChange={(v) => put('cover_image', v[0] || '')} /></Field></div>
          <div className="full"><Field label="Gallery" hint="Up to 12 photos of your own work. Do not upload ID or certificate scans."><ImagePicker max={12} value={f.gallery} onChange={(v) => put('gallery', v)} /></Field></div>
          <div className="full"><Field label="Logo or profile image"><ImagePicker max={1} value={f.logo ? [f.logo] : []} onChange={(v) => put('logo', v[0] || '')} /></Field></div>
          <Field label="Brand colour" error={errors.brand_color}>
            <div className="row" style={{ gap: 10 }}>
              <input type="color" aria-label="Brand colour" value={brandColours(f.brand_color).brand} onChange={set('brand_color')} style={{ width: 52, height: 40 }} />
              {f.brand_color
                ? <button type="button" className="btn btn-xs btn-ghost" onClick={() => put('brand_color', '')}><X style={{ width: 12, height: 12 }} /> Use the default</button>
                : <span className="tiny muted">Default navy</span>}
            </div>
          </Field>
        </div>
      </section>

      <section className="form-sec card">
        <h3>What is included and where</h3>
        <div className="form-grid">
          <LinesField label="What's included" hint="One item per line. Up to 20." error={errors.inclusions} value={f.inclusions} onChange={(v) => put('inclusions', v)} placeholder={'Site measurement\n3D design\nInstallation'} />
          <LinesField label="Areas you serve" hint="One area per line. Up to 30." error={errors.service_areas} value={f.service_areas} onChange={(v) => put('service_areas', v)} placeholder={'Adyar\nVelachery\nOMR'} />
          <Field label="Working hours" error={errors.working_hours} className="full">
            <input className="input" value={f.working_hours} onChange={set('working_hours')} maxLength={120} placeholder="Mon to Sat, 9.30 am to 6.30 pm" />
          </Field>
        </div>
      </section>

      <PackageList items={f.packages} onChange={(v) => put('packages', v)} />

      <BlockList title="Why choose us" hint="Only points you can stand behind. Up to 12." addLabel="Add a point" max={12}
                 items={f.features} onChange={(v) => put('features', v)} />
      <BlockList title="How it works" hint="The steps a customer goes through. Up to 8." addLabel="Add a step" max={8}
                 items={f.process_steps} onChange={(v) => put('process_steps', v)} />
      <FaqList items={f.faqs} onChange={(v) => put('faqs', v)} />

      <section className="form-sec card">
        <h3>Business and public contact</h3>
        <p className="muted small">Shown to everyone. Your registered address, PAN, GSTIN and documents are never shown.</p>
        <div className="form-grid">
          <Field label="Name shown on the page" error={errors.provider_name}>
            <input className="input" value={f.provider_name} onChange={set('provider_name')} maxLength={160} placeholder={user?.company_name || user?.name || ''} />
          </Field>
          <Field label="Years of experience" error={errors.experience_years}>
            <input className="input" inputMode="numeric" value={f.experience_years} onChange={(e) => put('experience_years', e.target.value.replace(/\D/g, '').slice(0, 2))} />
          </Field>
          <Field label="Public phone" error={errors['contact.phone']} hint="Blank uses your account mobile">
            <input className="input" value={f.contact.phone} onChange={nested('contact', 'phone')} maxLength={20} />
          </Field>
          <Field label="WhatsApp number" error={errors['contact.whatsapp']}>
            <input className="input" value={f.contact.whatsapp} onChange={nested('contact', 'whatsapp')} maxLength={20} />
          </Field>
          <Field label="Public email" error={errors['contact.email']}>
            <input className="input" type="email" value={f.contact.email} onChange={nested('contact', 'email')} maxLength={160} />
          </Field>
          <Field label="Website" error={errors['contact.website']}>
            <input className="input" type="url" value={f.contact.website} onChange={nested('contact', 'website')} maxLength={300} placeholder="https://" />
          </Field>
          <Field label="Public location" className="full" error={errors['contact.location']} hint="An area or a public office address. Blank shows the city.">
            <input className="input" value={f.contact.location} onChange={nested('contact', 'location')} maxLength={200} />
          </Field>
          <label className="checkline small full">
            <input type="checkbox" checked={f.contact.hide_account_phone} onChange={nested('contact', 'hide_account_phone')} />
            Do not show my account mobile number on this page
          </label>
          {['facebook', 'instagram', 'linkedin', 'youtube'].map((k) => (
            <Field key={k} label={`${k[0].toUpperCase()}${k.slice(1)} link`} error={errors[`social.${k}`]}>
              <input className="input" type="url" value={f.social[k]} onChange={nested('social', k)} maxLength={300} placeholder="https://" />
            </Field>
          ))}
        </div>
      </section>

      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <button type="button" className="btn btn-outline" onClick={() => nav(-1)}>Cancel</button>
        <div className="row" style={{ gap: 10 }}>
          <button type="button" className="btn btn-outline" onClick={() => setPreview(true)}><Eye /> Preview</button>
          <button className="btn btn-primary btn-lg" disabled={busy}>
            {busy ? <><span className="spinner" /> Saving…</> : f.status === 'inactive' ? 'Save as inactive' : editing ? 'Save changes' : 'Publish service'}
          </button>
        </div>
      </div>

      {preview && (
        <div className="ss-preview" role="dialog" aria-modal="true" aria-label="Preview of the service page">
          <div className="ss-preview-bar">
            <span>Preview of what is in the form. Nothing is saved or published.</span>
            <button type="button" className="btn btn-dark btn-xs" onClick={() => setPreview(false)} autoFocus>Close preview</button>
          </div>
          {/* links are switched off so that looking never loses unsaved work */}
          <div className="ss-preview-body" onClickCapture={(e) => { if (e.target.closest('a')) e.preventDefault(); }}>
            <ServiceSite site={previewSite(f, user || {}, saved)} />
          </div>
        </div>
      )}
    </form>
  );
}

function LinesField({ label, hint, error, value, onChange, placeholder }) {
  return (
    <Field label={label} hint={hint} error={error}>
      <textarea className="textarea" rows={5} aria-label={label} value={value.join('\n')} placeholder={placeholder} onChange={(e) => onChange(e.target.value ? e.target.value.split('\n') : [])} />
    </Field>
  );
}

function PackageList({ items, onChange }) {
  const edit = (i, k, v) => onChange(items.map((p, n) => (n === i ? { ...p, [k]: v } : p)));
  return (
    <section className="form-sec card">
      <h3>Price packages</h3>
      <p className="muted small">Optional. Up to 4. Visitors can enquire about a particular one.</p>
      <div className="stack" style={{ gap: 12 }}>
        {items.map((p, i) => (
          <div key={i} className="card card-p" style={{ background: 'var(--line-2)' }}>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <input className="input" style={{ flex: '2 1 180px' }} aria-label={`Package ${i + 1} name`} placeholder="Package name" value={p.name} maxLength={60} minLength={2} required onChange={(e) => edit(i, 'name', e.target.value)} />
              <input className="input" style={{ flex: '1 1 120px' }} aria-label={`Package ${i + 1} price`} placeholder="Price (₹)" inputMode="numeric" value={p.price} onChange={(e) => edit(i, 'price', e.target.value.replace(/\D/g, ''))} />
              <input className="input" style={{ flex: '1 1 120px' }} aria-label={`Package ${i + 1} unit`} placeholder="Unit, e.g. per home" value={p.unit} maxLength={40} onChange={(e) => edit(i, 'unit', e.target.value)} />
              <button type="button" className="btn btn-icon btn-ghost" aria-label={`Remove package ${i + 1}`} onClick={() => onChange(items.filter((_, n) => n !== i))}><Trash /></button>
            </div>
            <textarea className="textarea mt-2" rows={3} aria-label={`Package ${i + 1} contents`} placeholder="What it covers, one item per line" value={p.text} maxLength={600} onChange={(e) => edit(i, 'text', e.target.value)} />
          </div>
        ))}
      </div>
      {items.length < 4 && <button type="button" className="btn btn-outline btn-sm mt-2" onClick={() => onChange([...items, { name: '', price: '', unit: '', text: '' }])}><Plus /> Add a package</button>}
    </section>
  );
}

function FaqList({ items, onChange }) {
  const edit = (i, k, v) => onChange(items.map((q, n) => (n === i ? { ...q, [k]: v } : q)));
  return (
    <section className="form-sec card">
      <h3>Common questions</h3>
      <p className="muted small">Optional. Up to 10.</p>
      <div className="stack" style={{ gap: 12 }}>
        {items.map((q, i) => (
          <div key={i} className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
            <div className="stack" style={{ gap: 8, flex: 1, minWidth: 0 }}>
              <input className="input" aria-label={`Question ${i + 1}`} placeholder="Question" value={q.question} maxLength={160} minLength={3} required={!!q.answer} onChange={(e) => edit(i, 'question', e.target.value)} />
              <textarea className="textarea" rows={2} aria-label={`Answer ${i + 1}`} placeholder="Answer" value={q.answer} maxLength={600} required={!!q.question} onChange={(e) => edit(i, 'answer', e.target.value)} />
            </div>
            <button type="button" className="btn btn-icon btn-ghost" aria-label={`Remove question ${i + 1}`} onClick={() => onChange(items.filter((_, n) => n !== i))}><Trash /></button>
          </div>
        ))}
      </div>
      {items.length < 10 && <button type="button" className="btn btn-outline btn-sm mt-2" onClick={() => onChange([...items, { question: '', answer: '' }])}><Plus /> Add a question</button>}
    </section>
  );
}

/** A short list of title-and-text points. */
function BlockList({ title, hint, addLabel, max, items, onChange }) {
  const edit = (i, k, v) => onChange(items.map((b, n) => (n === i ? { ...b, [k]: v } : b)));
  return (
    <section className="form-sec card">
      <h3>{title}</h3>
      <p className="muted small">{hint}</p>
      <div className="stack" style={{ gap: 10 }}>
        {items.map((b, i) => (
          <div key={i} className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <input className="input" style={{ flex: '1 1 200px' }} aria-label={`${title} ${i + 1} title`} placeholder="Title" value={b.title} maxLength={80} minLength={2} required={!!b.text} onChange={(e) => edit(i, 'title', e.target.value)} />
            <input className="input" style={{ flex: '2 1 280px' }} aria-label={`${title} ${i + 1} detail`} placeholder="Short detail (optional)" value={b.text || ''} maxLength={300} onChange={(e) => edit(i, 'text', e.target.value)} />
            <button type="button" className="btn btn-icon btn-ghost" aria-label={`Remove ${title} ${i + 1}`} onClick={() => onChange(items.filter((_, n) => n !== i))}><Trash /></button>
          </div>
        ))}
      </div>
      {items.length < max && <button type="button" className="btn btn-outline btn-sm mt-2" onClick={() => onChange([...items, { title: '', text: '' }])}><Plus /> {addLabel}</button>}
    </section>
  );
}
