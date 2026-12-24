import { useState } from 'react';
import api, { errMsg, errFields } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Field, Notice } from '../ui.jsx';
import { CheckCircle } from '../Icons.jsx';
import { ENQUIRY_TYPES, MODE_LABEL, localToIso, minDateTimeLocal } from '../../utils/servicesPlatform.js';

/** The enquiry form on a professional's portfolio. Posts to /service-enquiries (a Lead, never a booking). */
export default function ProfessionalEnquiry({ professional, modes = [], title = 'Send an enquiry' }) {
  const { user } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({
    name: user?.name || '', phone: user?.phone || '', email: user?.email || '', message: '',
    enquiry_type: 'general', preferred_mode: '', preferred_at: '',
  });
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const consulting = form.enquiry_type === 'consultation';
  const type = ENQUIRY_TYPES.find((t) => t.value === form.enquiry_type);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(''); setErrors({});
    try {
      const body = {
        professional: professional.slug,
        name: form.name, phone: form.phone, enquiry_type: form.enquiry_type, consent,
      };
      if (form.email) body.email = form.email;
      if (form.message) body.message = form.message;
      if (consulting && form.preferred_mode) body.preferred_mode = form.preferred_mode;
      const at = consulting ? localToIso(form.preferred_at) : '';
      if (at) body.preferred_at = at;
      await api.post('/service-enquiries', body);
      setSent(true);
      toast.success('Enquiry sent. They will get back to you shortly.');
    } catch (err) {
      setError(errMsg(err));
      setErrors(errFields(err));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="center" style={{ padding: '10px 0' }}>
        <CheckCircle style={{ width: 42, height: 42, color: 'var(--brand-600)', margin: '0 auto 10px' }} />
        <h3>Enquiry sent</h3>
        <p className="muted small mt-1">{professional.display_name} has your details and will contact you on <b>{form.phone}</b>.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="stack" style={{ gap: 12 }}>
      {title && <h3 style={{ margin: 0 }}>{title}</h3>}
      {error && <Notice type="err">{error}</Notice>}

      <Field label="I would like to" error={errors.enquiry_type} hint={type?.hint}>
        <select className="select" value={form.enquiry_type} onChange={set('enquiry_type')}>
          {ENQUIRY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </Field>

      {consulting && (
        <div className="grid g-2" style={{ gap: 10 }}>
          <Field label="Preferred mode" error={errors.preferred_mode}>
            <select className="select" value={form.preferred_mode} onChange={set('preferred_mode')}>
              <option value="">Any</option>
              {(modes.length ? modes : Object.keys(MODE_LABEL)).map((m) => <option key={m} value={m}>{MODE_LABEL[m] || m}</option>)}
            </select>
          </Field>
          <Field label="Preferred time" error={errors.preferred_at}>
            <input className="input" type="datetime-local" value={form.preferred_at} min={minDateTimeLocal()} onChange={set('preferred_at')} />
          </Field>
        </div>
      )}

      <Field label="Your name" required error={errors.name}>
        <input className={`input ${errors.name ? 'invalid' : ''}`} value={form.name} onChange={set('name')} required />
      </Field>
      <Field label="Mobile number" required error={errors.phone}>
        <input className={`input ${errors.phone ? 'invalid' : ''}`} value={form.phone} onChange={set('phone')}
               inputMode="numeric" maxLength={10} placeholder="10 digit mobile" required />
      </Field>
      <Field label="Email" error={errors.email}>
        <input className={`input ${errors.email ? 'invalid' : ''}`} type="email" value={form.email} onChange={set('email')} />
      </Field>
      <Field label="Message" error={errors.message}>
        <textarea className="textarea" rows={3} maxLength={1500} value={form.message} onChange={set('message')}
                  placeholder="Tell them a little about what you need." />
      </Field>

      <label className="checkline tiny">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
        I agree to be contacted about this enquiry by {professional.display_name} and RNI Realestate.
      </label>
      <button className="btn btn-primary btn-block" disabled={busy || !consent}>
        {busy ? <><span className="spinner" /> Sending…</> : 'Send enquiry'}
      </button>
    </form>
  );
}
