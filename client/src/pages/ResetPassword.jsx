import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg, errFields } from '../api/client.js';
import { retryAfterSeconds, waitText, useCooldown } from '../utils/retryAfter.js';
import { Field, Notice, PageLoader } from '../components/ui.jsx';
import { Lock, Eye, EyeOff, ArrowRight } from '../components/Icons.jsx';

// The page the emailed link opens. States: checking, ready, expired/used/invalid, done.
export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState(token ? 'checking' : 'invalid');
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, startCooldown] = useCooldown();

  useEffect(() => {
    if (!token) return;
    let live = true;
    api.post('/auth/reset-password/check', { token })
      .then(({ data }) => { if (live) { setState(data.state); setMessage(data.message || ''); } })
      .catch((err) => {
        if (!live) return;
        if (err?.response?.status === 429) { startCooldown(retryAfterSeconds(err)); setError(errMsg(err)); setState('retry'); } else { setState('invalid'); setMessage(errMsg(err)); }
      });
    return () => { live = false; };
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e) {
    e.preventDefault();
    setError(''); setErrors({});
    if (form.password !== form.confirm) { setErrors({ confirm: 'The two passwords do not match' }); return; }
    setBusy(true);
    try {
      await api.post('/auth/reset-password', { token, new_password: form.password });
      setState('done');
    } catch (err) {
      const data = err?.response?.data;
      if (err?.response?.status === 429) { startCooldown(retryAfterSeconds(err)); setError(errMsg(err)); }
      else if (data?.state) { setState(data.state); setMessage(data.message); }
      else { setError(errMsg(err)); setErrors(errFields(err)); }
    } finally { setBusy(false); }
  }

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const dead = ['invalid', 'used', 'expired'].includes(state);

  return (
    <div className="auth-wrap auth-premium">
      <div className="auth-main" style={{ margin: '0 auto' }}>
        <div className="auth-card">
          <div className="auth-head">
            <div>
              <span className="auth-kicker">Account recovery</span>
              <h1>{state === 'done' ? 'Password changed' : 'Choose a new password'}</h1>
            </div>
          </div>

          {state === 'checking' && <PageLoader label="Checking your link…" />}

          {state === 'retry' && <div className="stack mt-3"><Notice type="err">{error}{cooldown > 0 && ` You can try again in ${waitText(cooldown)}.`}</Notice></div>}

          {dead && (
            <div className="stack mt-3">
              <Notice type="err">{message || 'This reset link is not valid.'}</Notice>
              <Link to="/forgot-password" className="btn btn-primary btn-block">Request a new link</Link>
              <Link to="/login" className="btn btn-outline btn-block">Back to login</Link>
            </div>
          )}

          {state === 'done' && (
            <div className="stack mt-3">
              <Notice type="ok">Your password has been changed. You were signed out everywhere; sign in with the new password.</Notice>
              <Link to="/login" className="btn btn-primary btn-block btn-lg">Go to login <ArrowRight /></Link>
            </div>
          )}

          {state === 'valid' && (
            <form onSubmit={submit} className="stack mt-3">
              {error && <Notice type="err">{error}{cooldown > 0 && ` You can try again in ${waitText(cooldown)}.`}</Notice>}
              <Field label="New password" required error={errors.password} hint="At least 12 characters; avoid common passwords and your own name or email.">
                <div className="input-icon">
                  <Lock />
                  <input className={`input ${errors.password ? 'invalid' : ''}`} type={show ? 'text' : 'password'} value={form.password}
                         onChange={set('password')} autoComplete="new-password" minLength={12} required />
                  <button type="button" className="auth-eye" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </Field>
              <Field label="Confirm new password" required error={errors.confirm}>
                <div className="input-icon">
                  <Lock />
                  <input className={`input ${errors.confirm ? 'invalid' : ''}`} type={show ? 'text' : 'password'} value={form.confirm}
                         onChange={set('confirm')} autoComplete="new-password" required />
                </div>
              </Field>
              <button className="btn btn-primary btn-block btn-lg" disabled={busy || cooldown > 0}>
                {busy ? <><span className="spinner" /> Saving…</> : cooldown > 0 ? <>Try again in {waitText(cooldown)}</> : <>Change password <ArrowRight /></>}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
