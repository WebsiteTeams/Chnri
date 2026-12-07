import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { errMsg, errFields } from '../api/client.js';
import { retryAfterSeconds, waitText, useCooldown } from '../utils/retryAfter.js';
import RoleTabs, { roleInfo } from '../components/RoleTabs.jsx';
import { Field, Notice } from '../components/ui.jsx';
import { Mail, Lock, Eye, EyeOff, Shield, Cube, Handshake, ArrowRight } from '../components/Icons.jsx';

// demo accounts are listed everywhere; set VITE_HIDE_DEMO_LOGINS=true at build time to hide them
const SHOW_DEMO = import.meta.env.VITE_HIDE_DEMO_LOGINS !== 'true';

// every demo account of the local seed; `tab` is the login tab it belongs to (admin signs in through the staff form)
const DEMO_ACCOUNTS = [
  { label: 'Buyer', email: 'buyer@demo.com', tab: 'buyer' },
  { label: 'Owner', email: 'owner@demo.com', tab: 'owner' },
  { label: 'Agent', email: 'agent@demo.com', tab: 'agent' },
  { label: 'Builder', email: 'builder@demo.com', tab: 'builder' },
  { label: 'Service provider', email: 'service@demo.com', tab: 'service' },
];

const POINTS = [
  { icon: Shield, title: 'Verified listings', text: 'Documents and ownership checked before going live.' },
  { icon: Cube, title: '3D walkthroughs', text: 'Tour any home in 360° before you step out.' },
  { icon: Handshake, title: 'Direct connect', text: 'Talk to owners, agents and builders with no middleman.' },
];

export default function Login() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { login, isAuthed, user } = useAuth();
  const toast = useToast();

  const [role, setRole] = useState(params.get('role') || 'buyer');
  const [form, setForm] = useState({ email: '', password: '' });
  const [show, setShow] = useState(false);
  const [error, setError] = useState(params.get('expired') ? 'Your session expired. Please login again.' : '');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  // seconds left before the server will accept another sign-in attempt (0 = none)
  const [cooldown, startCooldown] = useCooldown();

  // Buyers have no dashboard shell — land them on the homepage instead,
  // unless the caller asked for somewhere specific via ?next=.
  const explicitNext = params.get('next');
  const destFor = (u) => (u.role === 'employee' ? '/staff' : explicitNext || (u.role === 'buyer' ? '/' : '/dashboard'));
  const info = roleInfo(role);

  useEffect(() => { if (isAuthed) nav(destFor(user), { replace: true }); }, [isAuthed, user, nav, explicitNext]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    if (busy || cooldown > 0) return; // one request at a time; the server enforces the wait regardless
    setBusy(true); setError(''); setErrors({});
    try {
      const payload = { ...form, role };
      let loggedInUser;
      try {
        loggedInUser = await login(payload);
      } catch (err) {
        // The server checks the password before the account type, so "registered as X" means the
        // details are right and only the tab is wrong: move to the right tab and sign in once more.
        const actual = err?.response?.status === 403 && String(err.response.data?.message || '').match(/registered as (\w+)/)?.[1];
        if (!actual || actual === role || ['admin', 'employee'].includes(actual)) throw err;
        setRole(actual);
        loggedInUser = await login({ ...form, role: actual });
      }
      toast.success(`Welcome back, ${loggedInUser.name.split(' ')[0]}!`);
      nav(destFor(loggedInUser), { replace: true });
    } catch (err) {
      if (err?.response?.status === 429) {
        startCooldown(retryAfterSeconds(err));
        setError(errMsg(err, 'Too many sign-in attempts. Please wait before trying again.'));
      } else {
        setError(errMsg(err));
        setErrors(errFields(err));
      }
    } finally {
      setBusy(false);
    }
  }

  /** Fills in a demo account and switches to the tab or form it signs in through. */
  function useDemo(account) {
    const a = account || DEMO_ACCOUNTS.find((x) => x.tab === role) || DEMO_ACCOUNTS[1];
    if (a.tab) setRole(a.tab);
    setForm({ email: a.email, password: 'Test@123' });
    setError(''); setErrors({});
  }

  // staff and admins sign in on their own page; an old /login?staff=1 link goes there
  if (params.get('staff') === '1') return <Navigate to="/staff/login" replace />;

  return (
    <div className="auth-wrap auth-premium">
      <aside className="auth-side">
        <div>
          <span className="auth-eyebrow"><i /> Welcome back</span>
          <h2>Your property journey continues here.</h2>
          <p>
            Manage listings, track enquiries and close deals faster — all from one dashboard
            built for owners, agents, builders and service partners.
          </p>

          <ul className="auth-points">
            {POINTS.map((p) => {
              const Icon = p.icon;
              return (
                <li key={p.title}>
                  <span className="ic"><Icon /></span>
                  <span>
                    <b>{p.title}</b>
                    <span>{p.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <blockquote className="auth-quote">
          &ldquo;Listed my flat on a Monday and had four genuine site visits by the weekend.&rdquo;
          <footer className="small mt-1" style={{ color: 'rgba(255,255,255,.6)' }}>
            — Lakshmi N., Owner, Coimbatore
          </footer>
        </blockquote>
      </aside>

      <div className="auth-main">
        <div className="auth-card">
          <div className="auth-head">
            <div>
              <span className="auth-kicker">Sign in</span>
              <h1>Login to your account</h1>
              <p className="muted">Choose your account type and continue.</p>
            </div>
            <Link to="/staff/login" className="auth-switch">Staff / Admin login</Link>
          </div>

          <RoleTabs value={role} onChange={setRole} className="mb-3 mt-3" />
          <div className="alert alert-info mb-3" style={{ padding: '10px 14px' }}>
            <span className="tiny"><b>{info.title}</b> — {info.blurb}</span>
          </div>

          <form onSubmit={submit} className="stack">
            {error && (
              <Notice type="err">
                {error}{cooldown > 0 && ` You can try again in ${waitText(cooldown)}.`}
                {/registered as (admin|employee)/i.test(error) && (
                  <>
                    {' '}
                    <Link to="/staff/login" className="strong" style={{ textDecoration: 'underline' }}>
                      Go to the Staff / Admin login
                    </Link>
                  </>
                )}
              </Notice>
            )}

            <Field label="Email or mobile number" required error={errors.email}>
              <div className="input-icon">
                <Mail />
                <input className={`input ${errors.email ? 'invalid' : ''}`} value={form.email}
                       onChange={set('email')} placeholder="you@example.com" autoComplete="username" required />
              </div>
            </Field>

            <Field label="Password" required error={errors.password}>
              <div className="input-icon">
                <Lock />
                <input className={`input ${errors.password ? 'invalid' : ''}`}
                       type={show ? 'text' : 'password'} value={form.password} onChange={set('password')}
                       placeholder="Enter your password" autoComplete="current-password" required />
                <button type="button" className="auth-eye" onClick={() => setShow((s) => !s)}
                        aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </Field>

            <div className="row-between" style={{ marginTop: -4 }}>
              <label className="checkline"><input type="checkbox" defaultChecked /> Keep me signed in</label>
              {/* there is no self-service reset yet, so this says what actually works */}
              <Link to="/contact" className="small gold strong">Forgot password? Contact support</Link>
            </div>

            <button className="btn btn-primary btn-block btn-lg" disabled={busy || cooldown > 0}>
              {busy ? <><span className="spinner" /> Signing in…</> : cooldown > 0 ? <>Try again in {waitText(cooldown)}</> : <>Login as {info.label} <ArrowRight /></>}
            </button>
          </form>

          {/* demo logins: shown unless VITE_HIDE_DEMO_LOGINS=true */}
          {SHOW_DEMO && (
            <>
              <div className="auth-sep">or</div>

              <div className="demo-box">
                <b>Demo accounts</b>
                <p className="tiny muted">Password for all: <code>Test@123</code>. Click one to fill the form.</p>
                {DEMO_ACCOUNTS.map((a) => {
                  const on = form.email === a.email;
                  return (
                    <div className="demo-row" key={a.email}>
                      <span><b className="demo-role">{a.label}</b> <code>{a.email}</code></span>
                      <button type="button" className={`btn btn-xs ${on ? 'btn-primary' : 'btn-dark'}`} onClick={() => useDemo(a)} aria-label={`Use the demo ${a.label} account`}>
                        {on ? 'Selected' : 'Use'}
                      </button>
                    </div>
                  );
                })}
                <p className="tiny muted">Staff sign in at <Link to="/staff/login" className="gold strong">/staff/login</Link>; employee accounts are made by the admin.</p>
              </div>
            </>
          )}

          <p className="center small muted mt-3">
            New to RNI Realestate?{' '}
            <Link to={`/register?role=${role}`} className="gold strong">Create a free account</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
