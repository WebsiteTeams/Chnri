import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import api, { errMsg, TOKEN_KEY } from '../api/client.js';
import { retryAfterSeconds, waitText, useCooldown } from '../utils/retryAfter.js';
import { useAuth } from '../context/AuthContext.jsx';
import { LogoMark } from '../components/Logo.jsx';
import { Notice, PageLoader } from '../components/ui.jsx';
import { Mail, Lock, Eye, EyeOff, Shield, Users, Home, Inbox, ArrowRight } from '../components/Icons.jsx';
import './staff.css';

const STAFF_ROLES = ['employee', 'admin', 'telecaller'];
// demo accounts are listed everywhere; set VITE_HIDE_DEMO_LOGINS=true at build time to hide them
const SHOW_DEMO = import.meta.env.VITE_HIDE_DEMO_LOGINS !== 'true';
// demo staff accounts of the local seed
const DEMO_STAFF = [
  { label: 'Employee', email: 'staff@demo.com', note: 'owners, agents, builders and service providers assigned' },
  { label: 'Admin', email: 'admin@demo.com', note: 'opens the admin dashboard' },
  { label: 'Telecaller', email: 'telecaller1@demo.com', note: 'Priya Sharma: opens the telecalling workspace' },
  { label: 'Telecaller', email: 'telecaller2@demo.com', note: 'Karthik Raja' },
  { label: 'Telecaller', email: 'telecaller3@demo.com', note: 'Meena Iyer' },
];
// Where each kind of staff account works from.
const homeFor = (user) => {
  if (user.role === 'admin') return '/dashboard/admin';
  if (user.role === 'telecaller') return user.must_change_password ? '/dashboard/profile' : '/dashboard/telecalling';
  return user.must_change_password ? '/staff/profile?first=1' : '/staff';
};

/**
 * /staff/login — the sign-in for RNI staff only. Same authentication as the
 * rest of the site, but nothing here offers customer registration or the
 * Owner / Agent / Builder / Service Provider sign-ins, and a customer account
 * is turned away without being signed in.
 */
export default function StaffLogin() {
  const { user, ready, setUser } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [show, setShow] = useState(false);
  const [demoRole, setDemoRole] = useState('Employee');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // seconds left before the server will accept another sign-in attempt (0 = none)
  const [cooldown, startCooldown] = useCooldown();

  useEffect(() => { document.title = 'Staff sign in · RNI Real Estates'; }, []);

  if (!ready) return <PageLoader label="Checking your session…" />;
  if (user && STAFF_ROLES.includes(user.role)) return <Navigate to={homeFor(user)} replace />;

  async function submit(e) {
    e.preventDefault();
    if (busy || cooldown > 0) return; // one request at a time; the server enforces the wait regardless
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/auth/login', { email: form.email.trim(), password: form.password });
      if (!STAFF_ROLES.includes(data.user.role)) {
        // a customer account: not signed in here at all
        setError('This sign-in is for RNI staff only. Customer accounts sign in from the main site.');
        return;
      }
      localStorage.setItem(TOKEN_KEY, data.token);
      setUser(data.user);
      nav(homeFor(data.user), { replace: true });
    } catch (err) {
      if (err?.response?.status === 429) startCooldown(retryAfterSeconds(err));
      setError(errMsg(err, 'Could not sign in'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="staff-login">
      <aside className="staff-login-side">
        <LogoMark size={46} />
        <div>
          <span className="staff-login-tag"><Shield /> Staff Portal</span>
          <h1>RNI Real Estates<br />team workspace</h1>
          <p>Review the users assigned to you, verify new accounts and properties, and keep every lead moving.</p>
          <ul>
            <li><Users /> Your assigned Owners, Agents, Builders and Service Providers</li>
            <li><Shield /> User and property verification with a full approval history</li>
            <li><Home /> Properties stay off the public site until you approve them</li>
            <li><Inbox /> Leads and their status for every user you manage</li>
          </ul>
        </div>
        <small>Authorised staff only. Activity in this portal is recorded.</small>
      </aside>

      <main className="staff-login-main">
        <form className="staff-login-card card" onSubmit={submit} noValidate>
          <div className="staff-login-mobile-logo"><LogoMark size={38} /></div>
          <h2>Staff &amp; admin sign in</h2>
          <p className="muted small">For RNI employees and administrators. Use the email registered for you.</p>

          <div role="tablist" aria-label="Staff role" style={{ display: 'flex', gap: 6, margin: '14px 0 4px', padding: 4, background: '#f1f4f9', borderRadius: 999 }}>
            {['Employee', 'Admin', 'Telecaller'].map((r) => (
              <button key={r} type="button" role="tab" aria-selected={demoRole === r}
                      className={`btn btn-sm ${demoRole === r ? 'btn-primary' : ''}`}
                      style={{ flex: 1, ...(demoRole === r ? {} : { background: 'transparent', border: 0 }) }}
                      onClick={() => { setDemoRole(r); setForm({ email: '', password: '' }); setError(''); }}>{r}</button>
            ))}
          </div>

          {user && !STAFF_ROLES.includes(user.role) && (
            <Notice type="info">You are signed in with a customer account on this browser. Signing in here switches to your staff account.</Notice>
          )}
          {error && <Notice type="err">{error}{cooldown > 0 && ` You can try again in ${waitText(cooldown)}.`}</Notice>}

          <label className="field">
            <span>Work email</span>
            <div className="input-icon">
              <Mail />
              <input className="input" type="email" autoComplete="username" required autoFocus
                     value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                     placeholder="name@company.com" />
            </div>
          </label>

          <label className="field">
            <span>Password</span>
            <div className="input-icon" style={{ position: 'relative' }}>
              <Lock />
              <input className="input" type={show ? 'text' : 'password'} autoComplete="current-password" required
                     value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                     placeholder="Your password" style={{ paddingRight: 44 }} />
              <button type="button" className="staff-login-eye" onClick={() => setShow((s) => !s)}
                      aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>

          <button className="btn btn-dark btn-block btn-lg" disabled={busy || cooldown > 0}>
            {busy ? <><span className="spinner" /> Signing in…</> : cooldown > 0 ? <>Try again in {waitText(cooldown)}</> : <>Sign in <ArrowRight /></>}
          </button>

          {SHOW_DEMO && (
            <div className="demo-box">
              <b>Demo staff accounts</b>
              <p className="tiny muted">Password for all: <code>Test@123</code>. Click to fill the form.</p>
              {DEMO_STAFF.filter((a) => a.label === demoRole).map((a) => {
                const on = form.email === a.email;
                return (
                  <div className="demo-row" key={a.email}>
                    <span><b className="demo-role">{a.label}</b> <code>{a.email}</code></span>
                    <button type="button" className={`btn btn-xs ${on ? 'btn-primary' : 'btn-dark'}`} aria-label={`Use the demo ${a.label} account`}
                            onClick={() => { setForm({ email: a.email, password: 'Test@123' }); setError(''); }}>
                      {on ? 'Selected' : 'Use'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <p className="tiny muted">
            New here? Your administrator gives you a temporary password, which you replace at your first sign-in. Expired or forgotten? Ask your administrator to reset it.
          </p>
          <Link to="/" className="tiny muted" style={{ textDecoration: 'underline' }}>← Back to the RNI Real Estates website</Link>
        </form>
      </main>
    </div>
  );
}
