import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import api from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { LogoMark } from '../components/Logo.jsx';
import NotificationBell from '../components/NotificationBell.jsx';
import { Avatar, PageLoader } from '../components/ui.jsx';
import { PORTAL_LABEL, ADMIN_TYPE, adminTitle, portalNoun } from '../utils/format.js';
import {
  Dashboard, Users, Shield, Home, Inbox, Document, Settings, Logout, Menu, X, ChevronDown, Clock, CheckCircle,
} from '../components/Icons.jsx';
import './staff.css';

/**
 * /staff — the Employee Portal shell: its own sidebar and top bar, separate
 * from the customer dashboard. Everything shown inside comes from the staff
 * API, which only ever returns the users assigned to the signed-in employee.
 */
export default function StaffLayout() {
  const { user, ready, logout, managedPortals } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [counts, setCounts] = useState({});
  const menuRef = useRef(null);

  const isEmployee = !!user && user.role === 'employee';
  // the server refuses everything else until a temporary password is replaced
  const locked = isEmployee && !!user.must_change_password;

  // Queue sizes beside the menu items — refreshed as the employee moves
  // around, so an approval they just made is reflected.
  useEffect(() => {
    if (!isEmployee || locked) return;
    api.get('/admin/overview').then((r) => setCounts(r.data.data || {})).catch(() => setCounts({}));
  }, [isEmployee, locked, loc.pathname]);

  useEffect(() => { setOpen(false); setMenu(false); }, [loc.pathname]);
  useEffect(() => {
    const onClick = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(false); };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  if (!ready) return <PageLoader label="Checking your session…" />;
  if (!user) return <Navigate to="/staff/login" replace />;
  if (user.role === 'admin') return <Navigate to="/dashboard/admin" replace />; // admins work from their own dashboard
  if (!isEmployee) return <Navigate to="/" replace />;
  if (locked && loc.pathname !== '/staff/profile') return <Navigate to="/staff/profile?first=1" replace />;

  // Each kind of admin sees the pages for their own user types and nothing
  // else; the server enforces the same limits whatever is linked here.
  const has = (p) => managedPortals.includes(p);
  const one = managedPortals.length === 1;
  const noun = portalNoun(managedPortals);
  const sells = has('owner') || has('agent') || has('builder'); // these list properties
  const links = [
    { to: '/staff', label: 'Dashboard', icon: Dashboard, end: true },
    { to: '/staff/users', label: one ? noun : 'Assigned Users', icon: Users },
    { group: 'Verification' },
    { to: '/staff/user-verification', label: one ? `New ${noun} Registrations` : 'User Verification', icon: Shield, count: counts.pendingApprovals },
    ...(one && has('agent') ? [{ to: '/staff/agents', label: 'Agent Applications', icon: Document, count: counts.pendingAgentReview }] : []),
    ...(one && has('builder') ? [
      { to: '/staff/builders', label: 'Builder Applications', icon: Document, count: counts.pendingBuilderReview },
      { to: '/staff/projects', label: 'Projects', icon: Home, count: counts.pendingProjectVerification },
    ] : []),
    ...(one && has('service') ? [{ to: '/staff/service-providers', label: 'Service Provider Applications', icon: Document, count: counts.pendingServiceReview }] : []),
    ...(sells ? [
      { to: '/staff/properties-under-verification', label: 'Properties Under Verification', icon: Clock, count: counts.pendingProperties },
      { to: '/staff/properties', label: one ? `${PORTAL_LABEL[managedPortals[0]]} Properties` : 'Property Verification', icon: Home },
    ] : []),
    { group: 'Activity' },
    { to: '/staff/leads', label: one ? `${PORTAL_LABEL[managedPortals[0]]} Enquiries` : 'Leads', icon: Inbox },
    { to: '/staff/history', label: 'Approval History', icon: Document },
    { group: 'Account' },
    { to: '/staff/profile', label: 'Profile / Change Password', icon: Settings },
  ];

  const signOut = () => { logout(); nav('/staff/login', { replace: true }); };

  return (
    <div className="appshell staff-shell">
      {open && <div className="drawer-bg" onClick={() => setOpen(false)} />}
      <aside className={`app-sidebar ${open ? 'open' : ''}`}>
        <div className="app-sidebar-head">
          <Link to="/staff" className="staff-brand">
            <LogoMark size={30} />
            <span>Staff Portal</span>
          </Link>
          <button type="button" className="app-sidebar-close" onClick={() => setOpen(false)} aria-label="Close menu"><X /></button>
        </div>

        <nav className="dash-nav app-nav" aria-label="Employee portal">
          {links.map((l) => (l.group ? (
            <span key={l.group} className="app-nav-label">{l.group}</span>
          ) : (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              <l.icon /> {l.label}
              {l.count > 0 && <span className="cnt">{l.count}</span>}
            </NavLink>
          )))}
        </nav>

        <div className="staff-scope">
          <span className="tiny">You manage</span>
          <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
            {managedPortals.length
              ? managedPortals.map((p) => <span key={p} className="badge">{ADMIN_TYPE[p]}</span>)
              : <span className="tiny">No users assigned yet</span>}
          </div>
        </div>
      </aside>

      <div className="appshell-main">
        <header className="app-topbar">
          <div className="row" style={{ gap: 14 }}>
            <button type="button" className="app-menu-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Menu /></button>
            <h1 className="app-topbar-title">{managedPortals.length === 1 ? `${adminTitle(managedPortals)} Portal` : 'Employee Portal'}</h1>
          </div>
          <div className="row" style={{ gap: 10 }}>
            {!locked && <NotificationBell />}
            <div className="usermenu" ref={menuRef}>
              <button className="usermenu-btn" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
                <Avatar src={user.avatar_url} name={user.name} />
                <span className="usermenu-meta" style={{ textAlign: 'left' }}>
                  <span className="nm" style={{ display: 'block' }}>{user.name.split(' ')[0]}</span>
                  <span className="rl">{managedPortals.length === 1 ? adminTitle(managedPortals) : 'Employee'}</span>
                </span>
                <ChevronDown className="usermenu-caret" style={{ width: 15, height: 15, color: 'var(--muted)' }} />
              </button>
              {menu && (
                <div className="dropdown">
                  <Link to="/staff/profile"><Settings /> Profile / Change password</Link>
                  <hr />
                  <button onClick={signOut}><Logout /> Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="appshell-content">
          {/* nothing assigned yet: every page but the profile would only be an error */}
          {!managedPortals.length && !loc.pathname.startsWith('/staff/profile') ? (
            <div className="card center" style={{ padding: '56px 28px', maxWidth: 520, marginInline: 'auto' }}>
              <CheckCircle style={{ width: 40, height: 40, color: 'var(--muted)', margin: '0 auto 14px' }} />
              <h3>No users are assigned to you yet</h3>
              <p className="muted small mt-2">Once an administrator assigns Owners, Agents, Builders or Service Providers to your account, they appear here.</p>
              <Link to="/staff/profile" className="btn btn-outline mt-3">Profile / Change password</Link>
            </div>
          ) : <Outlet />}
        </div>
      </div>
    </div>
  );
}
