import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Field, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import ImagePicker from '../../../components/ImagePicker.jsx';
import { Rows, Section, TagsInput, chip } from '../../../components/services/FormKit.jsx';
import { MODE_LABEL } from '../../../utils/servicesPlatform.js';

const FIELDS = ['display_name', 'designation', 'headline', 'about', 'cover_image', 'photo', 'category_keys', 'expertise', 'services', 'qualifications', 'experience', 'experience_years', 'service_locations', 'consultation', 'pricing_note', 'contact', 'social', 'brand_color'];
const pick = (p) => Object.fromEntries(FIELDS.map((k) => [k, p[k]]));
const num = (v) => (v === '' || v === null || v === undefined ? '' : v);

/** The professional's own portfolio: everything the public profile shows, plus publishing. */
export default function PortfolioEditor() {
  const toast = useToast();
  const [p, setP] = useState(null);
  const [f, setF] = useState(null);
  const [cats, setCats] = useState([]);
  const [blockers, setBlockers] = useState([]);
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const apply = (data) => { setP(data); setF(pick(data)); setBlockers(data.publish_blockers || []); if (data.division_status) setStatus(data.division_status); };
  const load = useCallback(() => {
    setFailed('');
    return Promise.all([
      api.get('/professional-services/me/profile').then((r) => r.data.data),
      api.get('/service-categories', { params: { division: 'professional' } }).then((r) => r.data.data),
    ]).then(([profile, c]) => { apply(profile); setCats(c); }).catch((e) => setFailed(errMsg(e, 'Your portfolio could not be loaded')));
  }, []);
  useEffect(() => { load(); }, [load]);

  const put = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const sub = (k, key, v) => setF((x) => ({ ...x, [k]: { ...x[k], [key]: v } }));

  async function save() {
    setBusy('save'); setError('');
    try {
      const { data } = await api.put('/professional-services/me/profile', f);
      apply(data.data); toast.success('Portfolio saved');
      return true;
    } catch (e) { setError(errMsg(e)); toast.error(errMsg(e)); return false; } finally { setBusy(''); }
  }
  async function toggle(publish) {
    if (publish && !(await save())) return;
    setBusy('publish'); setError('');
    try {
      const { data } = await api.post(`/professional-services/me/${publish ? 'publish' : 'unpublish'}`);
      apply(data.data); toast.success(publish ? 'Your portfolio is live' : 'Your portfolio is hidden');
    } catch (e) { setError(errMsg(e)); toast.error(errMsg(e)); } finally { setBusy(''); }
  }

  if (failed) return <LoadError message={failed} onRetry={load} />;
  if (!f) return <PageLoader />;
  const [label, cls] = chip(p.status);
  const toggleKey = (k, v, max) => put(k, f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v].slice(0, max));

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div><h2>Portfolio</h2><p className="muted small mt-1">Your public professional profile.</p></div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className={`badge ${cls}`}>{label}</span>
          <Link className="btn btn-outline btn-sm" to={`/professionals/${p.slug}?preview=1`} target="_blank">Preview</Link>
          <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={save}>{busy === 'save' ? <span className="spinner" /> : 'Save'}</button>
          {p.status === 'published'
            ? <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={() => toggle(false)}>Unpublish</button>
            : <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => toggle(true)}>Save and publish</button>}
        </div>
      </div>

      {error && <Notice type="err">{error}</Notice>}
      {p.status !== 'published' && blockers.length > 0 && <Notice type="info"><b>Before you can publish:</b><ul style={{ margin: '6px 0 0 18px' }}>{blockers.map((b) => <li key={b}>{b}</li>)}</ul></Notice>}
      {p.status !== 'published' && status && status !== 'active' && <Notice type="info">Your professional account is <b>{chip(status)[0].toLowerCase()}</b>. Publishing opens once it is approved. <Link to="/dashboard/service/verification" className="strong">Verification</Link></Notice>}

      <Section title="Identity">
        <Field label="Name to show" required><input className="input" value={f.display_name} onChange={(e) => put('display_name', e.target.value)} /></Field>
        <Field label="Professional title" hint="e.g. Principal Architect"><input className="input" value={f.designation} onChange={(e) => put('designation', e.target.value)} /></Field>
        <div className="full"><Field label="Headline" hint="One line under your name"><input className="input" maxLength={200} value={f.headline} onChange={(e) => put('headline', e.target.value)} /></Field></div>
        <div className="full"><Field label="About you" hint="At least 50 characters"><textarea className="textarea" rows={6} maxLength={5000} value={f.about} onChange={(e) => put('about', e.target.value)} /></Field></div>
        <Field label="Photo"><ImagePicker max={1} value={f.photo ? [f.photo] : []} onChange={(v) => put('photo', v[0] || '')} /></Field>
        <Field label="Cover image"><ImagePicker max={1} value={f.cover_image ? [f.cover_image] : []} onChange={(v) => put('cover_image', v[0] || '')} /></Field>
        <Field label="Accent colour"><input type="color" value={/^#[0-9a-f]{6}$/i.test(f.brand_color) ? f.brand_color : '#b8893b'} onChange={(e) => put('brand_color', e.target.value)} aria-label="Accent colour" /></Field>
      </Section>

      <Section title="Categories and expertise" hint="Choose up to 5 categories so people can find you.">
        <div className="full pills">{cats.map((c) => <button type="button" key={c.key} className={`pill ${f.category_keys.includes(c.key) ? 'on' : ''}`} onClick={() => toggleKey('category_keys', c.key, 5)}>{c.label}</button>)}</div>
        <div className="full"><Field label="Areas of expertise"><TagsInput value={f.expertise} onChange={(v) => put('expertise', v)} max={20} placeholder="e.g. Vaastu planning" /></Field></div>
        <Field label="Years of experience"><input className="input" type="number" min="0" max="70" value={num(f.experience_years)} onChange={(e) => put('experience_years', e.target.value)} /></Field>
      </Section>

      <Section title="Services you offer" hint="Shown with a starting fee. Leave the fee empty for 'on request'.">
        <div className="full"><Rows rows={f.services} onChange={(v) => put('services', v)} blank={{ title: '', description: '', fee_from: '', fee_unit: '' }} max={20} addLabel="Add a service"
          render={(r, u) => (<>
            <input className="input" placeholder="Service name" value={r.title || ''} onChange={(e) => u({ title: e.target.value })} />
            <input className="input" placeholder="Short description" value={r.description || ''} onChange={(e) => u({ description: e.target.value })} />
            <input className="input" type="number" min="0" placeholder="Fee from (₹)" value={num(r.fee_from)} onChange={(e) => u({ fee_from: e.target.value })} />
            <input className="input" placeholder="per project / per hour" value={r.fee_unit || ''} onChange={(e) => u({ fee_unit: e.target.value })} />
          </>)} /></div>
        <div className="full"><Field label="Pricing note"><textarea className="textarea" rows={2} maxLength={1000} value={f.pricing_note} onChange={(e) => put('pricing_note', e.target.value)} /></Field></div>
      </Section>

      <Section title="Where you work">
        <div className="full"><Rows rows={f.service_locations} onChange={(v) => put('service_locations', v)} blank={{ city: '', localities: [] }} max={15} addLabel="Add a city"
          render={(r, u) => (<>
            <input className="input" placeholder="City" value={r.city || ''} onChange={(e) => u({ city: e.target.value })} />
            <TagsInput value={r.localities || []} onChange={(v) => u({ localities: v })} max={20} placeholder="Localities (optional)" />
          </>)} /></div>
      </Section>

      <Section title="Consultation" hint="How people can talk to you, and what it costs.">
        <div className="full pills">{Object.entries(MODE_LABEL).map(([k, l]) => (
          <button type="button" key={k} className={`pill ${f.consultation.modes?.includes(k) ? 'on' : ''}`}
                  onClick={() => sub('consultation', 'modes', f.consultation.modes?.includes(k) ? f.consultation.modes.filter((x) => x !== k) : [...(f.consultation.modes || []), k])}>{l}</button>))}</div>
        <Field label="Fee (₹)"><input className="input" type="number" min="0" value={num(f.consultation.fee)} onChange={(e) => sub('consultation', 'fee', e.target.value)} /></Field>
        <Field label="Fee unit"><input className="input" placeholder="per hour" value={f.consultation.fee_unit || ''} onChange={(e) => sub('consultation', 'fee_unit', e.target.value)} /></Field>
        <div className="full"><Field label="Availability"><input className="input" placeholder="Weekdays 10am to 6pm" maxLength={300} value={f.consultation.availability_text || ''} onChange={(e) => sub('consultation', 'availability_text', e.target.value)} /></Field></div>
        <label className="checkline full"><input type="checkbox" checked={!!f.consultation.free_first_call} onChange={(e) => sub('consultation', 'free_first_call', e.target.checked)} /> The first call is free</label>
      </Section>

      <Section title="Qualifications">
        <div className="full"><Rows rows={f.qualifications} onChange={(v) => put('qualifications', v)} blank={{ title: '', institution: '', year: '', credential_no: '' }} max={15} addLabel="Add a qualification"
          render={(r, u) => (<>
            <input className="input" placeholder="Qualification" value={r.title || ''} onChange={(e) => u({ title: e.target.value })} />
            <input className="input" placeholder="Institution" value={r.institution || ''} onChange={(e) => u({ institution: e.target.value })} />
            <input className="input" type="number" placeholder="Year" value={num(r.year)} onChange={(e) => u({ year: e.target.value })} />
            <input className="input" placeholder="Registration no. (kept private)" value={r.credential_no || ''} onChange={(e) => u({ credential_no: e.target.value })} />
          </>)} /></div>
      </Section>

      <Section title="Experience">
        <div className="full"><Rows rows={f.experience} onChange={(v) => put('experience', v)} blank={{ role: '', organisation: '', from_year: '', to_year: '', summary: '' }} max={15} addLabel="Add a role"
          render={(r, u) => (<>
            <input className="input" placeholder="Role" value={r.role || ''} onChange={(e) => u({ role: e.target.value })} />
            <input className="input" placeholder="Organisation" value={r.organisation || ''} onChange={(e) => u({ organisation: e.target.value })} />
            <input className="input" type="number" placeholder="From year" value={num(r.from_year)} onChange={(e) => u({ from_year: e.target.value })} />
            <input className="input" type="number" placeholder="To year (empty = present)" value={num(r.to_year)} onChange={(e) => u({ to_year: e.target.value })} />
            <input className="input" placeholder="Summary" value={r.summary || ''} onChange={(e) => u({ summary: e.target.value })} />
          </>)} /></div>
      </Section>

      <Section title="Contact" hint="Shown on your profile. Enquiries from the form reach you in Enquiries / Leads.">
        <Field label="Phone"><input className="input" value={f.contact.phone || ''} onChange={(e) => sub('contact', 'phone', e.target.value)} /></Field>
        <Field label="WhatsApp"><input className="input" value={f.contact.whatsapp || ''} onChange={(e) => sub('contact', 'whatsapp', e.target.value)} /></Field>
        <Field label="Email"><input className="input" type="email" value={f.contact.email || ''} onChange={(e) => sub('contact', 'email', e.target.value)} /></Field>
        <label className="checkline"><input type="checkbox" checked={!!f.contact.hide_phone} onChange={(e) => sub('contact', 'hide_phone', e.target.checked)} /> Hide my phone number (enquiry form only)</label>
        {['website', 'linkedin', 'instagram', 'youtube'].map((k) => <Field key={k} label={k[0].toUpperCase() + k.slice(1)}><input className="input" placeholder="https://" value={f.social[k] || ''} onChange={(e) => sub('social', k, e.target.value)} /></Field>)}
      </Section>

      <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
        <Link to="/dashboard/provider/projects" className="btn btn-ghost">Manage projects</Link>
        <button className="btn btn-primary" disabled={!!busy} onClick={save}>{busy === 'save' ? <span className="spinner" /> : 'Save portfolio'}</button>
      </div>
    </div>
  );
}
