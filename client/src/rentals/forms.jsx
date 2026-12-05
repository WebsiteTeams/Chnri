// Small pieces every rental screen shares: dialogs, fields and data loading.
import { useCallback, useEffect, useState } from 'react';
import api, { errFields, errMsg } from '../api/client.js';
import { Field, Modal, Notice } from '../components/ui.jsx';

/** Submit handling: the server's message and field errors show in the form. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  const submit = async (work) => {
    setBusy(true);
    setError('');
    setFields({});
    try { await work(); } catch (e) { setError(errMsg(e)); setFields(errFields(e)); } finally { setBusy(false); }
  };
  return { busy, error, fields, submit };
}

export function useForm(initial) {
  const [form, setForm] = useState(initial);
  const bind = (key) => ({ value: form[key], onChange: (e) => { const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value; setForm((f) => ({ ...f, [key]: v })); } });
  return [form, bind, setForm];
}

/** GET with loading, error and reload. A null url loads nothing. */
export function useLoad(url) {
  const [state, setState] = useState({ url: null, data: null, error: '' });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!url) return undefined;
    const controller = new AbortController();
    api.get(url, { signal: controller.signal })
      .then((r) => setState({ url, data: r.data, error: '' }))
      .catch((e) => { if (e.code !== 'ERR_CANCELED') setState({ url, data: null, error: errMsg(e) }); });
    return () => controller.abort();
  }, [url, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  const current = state.url === url;
  return { data: current ? state.data : null, error: current ? state.error : '', reload };
}

export const Dialog = ({ title, onClose, state, onSubmit, label, danger, children }) => (
  <Modal title={title} onClose={() => !state.busy && onClose()}>
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }}>
      <Notice type="err">{state.error}</Notice>
      {children}
      <div className="row wrap rn-dialog-foot">
        {danger}
        <span className="rn-grow" />
        <button type="button" className="btn btn-outline" disabled={state.busy} onClick={onClose}>Cancel</button>
        {onSubmit && <button type="submit" className="btn btn-primary" disabled={state.busy}>{state.busy ? 'Working…' : label}</button>}
      </div>
    </form>
  </Modal>
);

export const Input = ({ label, error, hint, required, ...props }) => <Field label={label} required={required} error={error} hint={hint}><input className={`input ${error ? 'invalid' : ''}`} {...props} /></Field>;
export const Select = ({ label, options, required, error, hint, ...props }) => <Field label={label} required={required} error={error} hint={hint}><select className="select" {...props}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>;
export const Area = ({ label, error, hint, required, ...props }) => <Field label={label} required={required} error={error} hint={hint}><textarea className="textarea" rows={3} {...props} /></Field>;
