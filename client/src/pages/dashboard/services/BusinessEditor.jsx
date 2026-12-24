import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Field, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import ImagePicker from '../../../components/ImagePicker.jsx';
import { Rows, Section, TagsInput, chip } from '../../../components/services/FormKit.jsx';
import { DAYS, hoursForEditor, hoursToApi } from '../../../utils/homeServices.js';

const toForm = (b) => ({
  business_name: b.business_name, tagline: b.tagline, about: b.about, logo: b.logo, cover_image: b.cover_image, images: b.images,
  category_keys: b.category_keys, service_areas: b.service_areas, contact: b.contact,
  av: { ...b.availability, hours: hoursForEditor(b.availability.working_hours) },
});

/** The home service business: profile, areas served, working hours and booking rules, publishing. */
export default function BusinessEditor() {
  const toast = useToast();
  const [b, setB] = useState(null);
  const [f, setF] = useState(null);
  const [cats, setCats] = useState([]);
  const [failed, setFailed] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const apply = (data) => { setB(data); setF(toForm(data)); };
  const load = useCallback(() => {
    setFailed('');
    return Promise.all([
      api.get('/home-services/me/business').then((r) => r.data.data),
      api.get('/service-categories', { params: { division: 'home' } }).then((r) => r.data.data),
    ]).then(([biz, c]) => { apply(biz); setCats(c); }).catch((e) => setFailed(errMsg(e, 'Your business could not be loaded')));
  }, []);
  useEffect(() => { load(); }, [load]);

  const put = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const sub = (k, key, v) => setF((x) => ({ ...x, [k]: { ...x[k], [key]: v } }));
  const setDay = (i, patch) => setF((x) => ({ ...x, av: { ...x.av, hours: x.av.hours.map((h, k) => (k === i ? { ...h, ...patch } : h)) } }));

  async function save() {
    setBusy('save'); setError('');
    try {
      const { business_name, tagline, about, logo, cover_image, images, category_keys, service_areas, contact } = f;
      await api.put('/home-services/me/business', { business_name, tagline, about, logo, cover_image, images, category_keys, service_areas, contact });
      const a = f.av;
      const { data } = await api.put('/home-services/me/availability', {
        accepting_bookings: a.accepting_bookings, lead_time_hours: Number(a.lead_time_hours), slot_minutes: Number(a.slot_minutes), max_per_slot: Number(a.max_per_slot),
        blocked_dates: a.blocked_dates, working_hours: hoursToApi(a.hours),
      });
      const fresh = await api.get('/home-services/me/business').then((r) => r.data.data);
      apply({ ...data.data, division_status: fresh.division_status, publish_blockers: fresh.publish_blockers });
      toast.success('Business saved');
      return true;
    } catch (e) { setError(errMsg(e)); toast.error(errMsg(e)); return false; } finally { setBusy(''); }
  }
  async function toggle(publish) {
    if (publish && !(await save())) return;
    setBusy('publish'); setError('');
    try {
      await api.post(`/home-services/me/${publish ? 'publish' : 'unpublish'}`);
      await load(); toast.success(publish ? 'Your business is live' : 'Your business is hidden');
    } catch (e) { setError(errMsg(e)); toast.error(errMsg(e)); } finally { setBusy(''); }
  }

  if (failed) return <LoadError message={failed} onRetry={load} />;
  if (!f) return <PageLoader />;
  const [label, cls] = chip(b.status === 'draft' ? 'draft' : b.status);
  const toggleCat = (k) => put('category_keys', f.category_keys.includes(k) ? f.category_keys.filter((x) => x !== k) : [...f.category_keys, k].slice(0, 6));

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div><h2>Business</h2><p className="muted small mt-1">What customers see when they book you.</p></div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className={`badge ${cls}`}>{label}</span>
          <Link className="btn btn-outline btn-sm" to={`/services/home/${b.slug}?preview=1`} target="_blank">Preview</Link>
          <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={save}>{busy === 'save' ? <span className="spinner" /> : 'Save'}</button>
          {b.status === 'published'
            ? <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={() => toggle(false)}>Unpublish</button>
            : <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => toggle(true)}>Save and publish</button>}
        </div>
      </div>

      {error && <Notice type="err">{error}</Notice>}
      {b.status !== 'published' && b.division_status && b.division_status !== 'active' && <Notice type="info">Your home services account is <b>{chip(b.division_status)[0].toLowerCase()}</b>. You can build your business now; publishing opens once RNI approves it. <Link to="/dashboard/provider" className="strong">See what is needed</Link></Notice>}
      {b.status !== 'published' && b.publish_blockers?.length > 0 && <Notice type="info"><b>Before you can publish:</b><ul style={{ margin: '6px 0 0 18px' }}>{b.publish_blockers.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}

      <Section title="About your business">
        <div className="full"><Field label="Business name" required><input className="input" value={f.business_name} onChange={(e) => put('business_name', e.target.value)} /></Field></div>
        <div className="full"><Field label="Tagline"><input className="input" maxLength={200} value={f.tagline} onChange={(e) => put('tagline', e.target.value)} /></Field></div>
        <div className="full"><Field label="About"><textarea className="textarea" rows={5} maxLength={4000} value={f.about} onChange={(e) => put('about', e.target.value)} /></Field></div>
        <Field label="Logo"><ImagePicker max={1} value={f.logo ? [f.logo] : []} onChange={(v) => put('logo', v[0] || '')} /></Field>
        <Field label="Cover image"><ImagePicker max={1} value={f.cover_image ? [f.cover_image] : []} onChange={(v) => put('cover_image', v[0] || '')} /></Field>
        <div className="full"><Field label="Photos of your work" hint="Up to 12"><ImagePicker max={12} value={f.images} onChange={(v) => put('images', v)} /></Field></div>
      </Section>

      <Section title="What you do" hint="Choose up to 6 categories.">
        <div className="full pills">{cats.map((c) => <button type="button" key={c.key} className={`pill ${f.category_keys.includes(c.key) ? 'on' : ''}`} onClick={() => toggleCat(c.key)}>{c.label}</button>)}</div>
      </Section>

      <Section title="Areas you serve" hint="Customers outside these cities cannot book you. Add pincodes to narrow a city, or leave them empty for the whole city.">
        <div className="full"><Rows rows={f.service_areas} onChange={(v) => put('service_areas', v)} blank={{ city: '', localities: [], pincodes: [] }} max={15} addLabel="Add a city"
          render={(r, u) => (<>
            <input className="input" placeholder="City" value={r.city || ''} onChange={(e) => u({ city: e.target.value })} />
            <TagsInput value={r.localities || []} onChange={(v) => u({ localities: v })} max={30} placeholder="Localities (optional)" />
            <TagsInput value={r.pincodes || []} onChange={(v) => u({ pincodes: v.filter((p) => /^\d{0,6}$/.test(p)) })} max={50} placeholder="Pincodes, 6 digits (optional)" />
          </>)} /></div>
      </Section>

      <Section title="Working hours" hint="Time slots are made from these.">
        <div className="full stack" style={{ gap: 8 }}>
          {f.av.hours.map((h, i) => (
            <div key={h.day} className="hs-hours">
              <b>{DAYS[h.day]}</b>
              <label className="checkline"><input type="checkbox" checked={!h.closed} onChange={(e) => setDay(i, { closed: !e.target.checked })} /> Open</label>
              <input className="input" type="time" disabled={h.closed} value={h.open} onChange={(e) => setDay(i, { open: e.target.value })} aria-label={`${DAYS[h.day]} opens`} />
              <input className="input" type="time" disabled={h.closed} value={h.close} onChange={(e) => setDay(i, { close: e.target.value })} aria-label={`${DAYS[h.day]} closes`} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Booking rules">
        <label className="checkline full"><input type="checkbox" checked={f.av.accepting_bookings} onChange={(e) => setF((x) => ({ ...x, av: { ...x.av, accepting_bookings: e.target.checked } }))} /> Accept new bookings</label>
        <Field label="Slot length"><select className="select" value={f.av.slot_minutes} onChange={(e) => setF((x) => ({ ...x, av: { ...x.av, slot_minutes: e.target.value } }))}>{[30, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></Field>
        <Field label="Jobs per slot" hint="How many bookings you can take at the same time"><input className="input" type="number" min="1" max="50" value={f.av.max_per_slot} onChange={(e) => setF((x) => ({ ...x, av: { ...x.av, max_per_slot: e.target.value } }))} /></Field>
        <Field label="Notice needed (hours)"><input className="input" type="number" min="0" max="720" value={f.av.lead_time_hours} onChange={(e) => setF((x) => ({ ...x, av: { ...x.av, lead_time_hours: e.target.value } }))} /></Field>
        <div className="full"><Field label="Days off" hint="Dates you will not take bookings. Use YYYY-MM-DD."><TagsInput value={f.av.blocked_dates} onChange={(v) => setF((x) => ({ ...x, av: { ...x.av, blocked_dates: v.filter((d) => /^\d{0,4}(-\d{0,2}){0,2}$/.test(d)) } }))} max={120} placeholder="2026-12-31" /></Field></div>
      </Section>

      <Section title="Contact">
        <Field label="Phone"><input className="input" value={f.contact.phone || ''} onChange={(e) => sub('contact', 'phone', e.target.value)} /></Field>
        <Field label="WhatsApp"><input className="input" value={f.contact.whatsapp || ''} onChange={(e) => sub('contact', 'whatsapp', e.target.value)} /></Field>
        <Field label="Email"><input className="input" type="email" value={f.contact.email || ''} onChange={(e) => sub('contact', 'email', e.target.value)} /></Field>
      </Section>

      <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
        <Link to="/dashboard/provider/home-services" className="btn btn-ghost">Manage services</Link>
        <button className="btn btn-primary" disabled={!!busy} onClick={save}>{busy === 'save' ? <span className="spinner" /> : 'Save business'}</button>
      </div>
    </div>
  );
}
