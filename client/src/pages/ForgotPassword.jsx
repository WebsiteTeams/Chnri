import { useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { retryAfterSeconds, waitText, useCooldown } from '../utils/retryAfter.js';
import { Field, Notice } from '../components/ui.jsx';
import { Mail, ArrowRight } from '../components/Icons.jsx';

// Asks for a reset link. The page says the same thing whether or not the account exists.
export default function ForgotPassword() {
  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [cooldown, startCooldown] = useCooldown();

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/auth/forgot-password', { identifier: identifier.trim() });
      setDone(data.message);
    } catch (err) {
      if (err?.response?.status === 429) {
        startCooldown(retryAfterSeconds(err));
        setError(errMsg(err, 'Too many requests. Please wait before trying again.'));
      } else setError(errMsg(err));
    } finally { setBusy(false); }
  }

  return (
    <div className="auth-wrap auth-premium">
      <div className="auth-main" style={{ margin: '0 auto' }}>
        <div className="auth-card">
          <div className="auth-head">
            <div>
              <span className="auth-kicker">Account recovery</span>
              <h1>Forgot your password?</h1>
              <p className="muted">Enter the email or mobile number of your account. We will email you a link to choose a new password.</p>
            </div>
          </div>

          {done ? (
            <div className="stack mt-3">
              <Notice type="ok">{done}</Notice>
              <p className="small muted">The link works once and expires soon. If nothing arrives in a few minutes, check your spam folder, or try again.</p>
              <button type="button" className="btn btn-outline btn-block" onClick={() => { setDone(''); }}>Use a different email or number</button>
              <Link to="/login" className="btn btn-primary btn-block">Back to login</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="stack mt-3">
              {error && <Notice type="err">{error}{cooldown > 0 && ` You can try again in ${waitText(cooldown)}.`}</Notice>}
              <Field label="Email or mobile number" required>
                <div className="input-icon">
                  <Mail />
                  <input className="input" value={identifier} onChange={(e) => setIdentifier(e.target.value)}
                         placeholder="you@example.com" autoComplete="username" required minLength={3} />
                </div>
              </Field>
              <button className="btn btn-primary btn-block btn-lg" disabled={busy || cooldown > 0}>
                {busy ? <><span className="spinner" /> Sending…</> : cooldown > 0 ? <>Try again in {waitText(cooldown)}</> : <>Email me a reset link <ArrowRight /></>}
              </button>
              <p className="center small muted">
                Remembered it? <Link to="/login" className="gold strong">Back to login</Link>
              </p>
              <p className="center tiny muted">Staff accounts can also be reset by an administrator.</p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
