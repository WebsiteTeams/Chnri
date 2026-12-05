import { useState } from 'react';
import api, { errFields, errMsg } from '../api/client.js';
import { Field, Notice } from '../components/ui.jsx';

export default function OrganizationForm({ organization, submitLabel, onSaved }) {
  const [form, setForm] = useState({ name: organization?.name || '', phone: organization?.phone || '', email: organization?.email || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setFields({});
    try {
      const { data } = organization ? await api.put(`/rentals/organizations/${organization.id}`, form) : await api.post('/rentals/organizations', form);
      await onSaved(data.data);
    } catch (err) { setError(errMsg(err)); setFields(errFields(err)); } finally { setBusy(false); }
  }

  return (
    <form className="stack mt-2" onSubmit={save} noValidate>
      <Notice type="err">{error}</Notice>
      <Field label="Business or organization name" required error={fields.name}><input className="input" value={form.name} onChange={set('name')} maxLength={160} /></Field>
      <div className="rn-two">
        <Field label="Phone" error={fields.phone}><input className="input" type="tel" value={form.phone} onChange={set('phone')} maxLength={20} /></Field>
        <Field label="Email" error={fields.email}><input className="input" type="email" value={form.email} onChange={set('email')} maxLength={160} /></Field>
      </div>
      <div><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button></div>
    </form>
  );
}
