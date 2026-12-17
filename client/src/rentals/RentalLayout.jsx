import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import api, { errMsg } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Logo from '../components/Logo.jsx';
import NotificationBell from '../components/NotificationBell.jsx';
import { Avatar, LoadError, PageLoader } from '../components/ui.jsx';
import { Building, Calendar, ChevronLeft, Dashboard, Inbox, Menu, Settings, Shield, User, Users, X } from '../components/Icons.jsx';
import { ROLES } from '../utils/rental.js';
import OrganizationForm from './OrganizationForm.jsx';
import './rentals.css';

const CHOSEN = 'rni_rental_org';
const remembered = () => { try { return localStorage.getItem(CHOSEN); } catch { return null; } };

/** The rental management workspace: its own sidebar, the organization and
 *  property switchers, and invitations waiting for an answer. */
export default function RentalLayout() {
  const { user, ready, logout } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const current = useMatch('/rentals/properties/:id/*')?.params.id;
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');
  const [orgId, setOrgId] = useState(remembered);
  const [properties, setProperties] = useState([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => api.get('/rentals/me')
    .then((r) => { setMe(r.data); setError(''); return r.data; })
    .catch((e) => setError(errMsg(e))), []);
  useEffect(() => { if (user && !['employee', 'telecaller'].includes(user.role)) load(); }, [user, load]);
  useEffect(() => setOpen(false), [pathname]);

  const org = me?.organizations.find((o) => o.id === orgId) || me?.organizations[0] || null;
  const choose = (id) => {
    setOrgId(id);
    try { localStorage.setItem(CHOSEN, id); } catch { /* private mode */ }
  };

  const reloadProperties = useCallback(() => {
    if (!org || org.status !== 'active') { setProperties([]); return; }
    api.get(`/rentals/organizations/${org.id}/summary`).then((r) => setProperties(r.data.properties)).catch(() => setProperties([]));
  }, [org?.id, org?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(reloadProperties, [reloadProperties]);

  if (!ready) return <PageLoader label="Checking your session…" />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(pathname)}`} replace />;
  if (user.role === 'employee') return <Navigate to="/staff" replace />;
  if (user.role === 'telecaller') return <Navigate to="/dashboard/telecalling" replace />;
  if (error && !me) return <div className="container section"><LoadError title="We could not open rental management" message={error} onRetry={load} /></div>;
  if (!me) return <PageLoader label="Opening rental management…" />;

  async function answer(invite, yes) {
    try {
      const { data } = await api.post(`/rentals/invitations/${invite.id}/${yes ? 'accept' : 'decline'}`);
      if (yes) choose(data.data.id);
      toast.success(yes ? `You joined ${invite.organization}` : 'Invitation declined');
      await load();
      if (yes) nav('/rentals');
    } catch (e) { toast.error(errMsg(e)); }
  }

  const links = [
    ...(org ? [
      { to: '/rentals', label: 'Dashboard', icon: Dashboard, end: true },
      { to: '/rentals/properties', label: 'Properties', icon: Building },
    ] : []),
    ...(org?.permissions.includes('lead.view') ? [{ to: '/rentals/leads', label: 'Enquiries', icon: Inbox }] : []),
    ...(org?.permissions.includes('tenant.view') ? [{ to: '/rentals/tenants', label: 'Tenants', icon: User }] : []),
    ...(org?.permissions.some((p) => p === 'booking.view' || p === 'tenant.view') ? [{ to: '/rentals/bookings', label: 'Bookings and stays', icon: Calendar }] : []),
    ...(org?.permissions.includes('members.manage') ? [{ to: '/rentals/team', label: 'Team', icon: Users }] : []),
    ...(org?.permissions.includes('org.manage') ? [{ to: '/rentals/settings', label: 'Organization', icon: Settings }] : []),
    ...(me.is_platform_admin ? [{ to: '/rentals/platform', label: 'All organizations', icon: Shield }] : []),
  ];
  const home = user.role === 'buyer' ? '/' : '/dashboard';
  const platform = pathname === '/rentals/platform';

  return (
    <div className="appshell">
      {open && <div className="drawer-bg" onClick={() => setOpen(false)} />}
      <aside className={`app-sidebar ${open ? 'open' : ''}`}>
        <div className="app-sidebar-head">
          <Logo size={34} />
          <button type="button" className="app-sidebar-close" onClick={() => setOpen(false)} aria-label="Close menu"><X /></button>
        </div>
        <nav className="dash-nav app-nav" aria-label="Rental management">
          <span className="app-nav-label">Rental management</span>
          {links.map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}><Icon /> {label}</NavLink>)}
          <span className="app-nav-label">Portal</span>
          <Link to={home}><ChevronLeft /> {user.role === 'buyer' ? 'Back to website' : 'Back to dashboard'}</Link>
        </nav>
      </aside>

      <div className="appshell-main">
        <header className="rn-top">
          <button type="button" className="btn btn-icon btn-ghost rn-menu" onClick={() => setOpen(true)} aria-label="Open menu"><Menu /></button>
          <div className="rn-switch">
            {org && (
              <select className="select" aria-label="Organization" value={org.id} onChange={(e) => { choose(e.target.value); nav('/rentals'); }}>
                {me.organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            )}
            {properties.length > 0 && (
              <select className="select" aria-label="Go to property" value={current && properties.some((p) => p.id === current) ? current : ''}
                      onChange={(e) => nav(e.target.value ? `/rentals/properties/${e.target.value}` : '/rentals/properties')}>
                <option value="">All properties</option>
                {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
          </div>
          <div className="rn-user">
            {org && <span className="badge badge-blue rn-role">{ROLES[org.role]}</span>}
            <NotificationBell />
            <Avatar src={user.avatar_url} name={user.name} size="sm" />
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => { logout(); nav('/'); }}>Sign out</button>
          </div>
        </header>

        <div className="appshell-content">
          {me.invitations.map((invite) => (
            <div key={invite.id} className="card card-p rn-invite">
              <span><b>{invite.organization}</b> invited you to join as <b>{ROLES[invite.role]}</b>{invite.invited_by && ` (from ${invite.invited_by})`}.</span>
              <span className="row" style={{ gap: 8 }}>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => answer(invite, true)}>Accept</button>
                <button type="button" className="btn btn-sm btn-outline" onClick={() => answer(invite, false)}>Decline</button>
              </span>
            </div>
          ))}

          {!org && !platform ? (
            <div className="rn-start card card-p">
              <h2>Rental management</h2>
              <p className="muted">Run PGs, hostels, flats and co-living spaces: properties, floors, rooms and beds, with a team that sees only what you assign.</p>
              {me.can_create
                ? <OrganizationForm submitLabel="Create organization" onSaved={async (o) => { choose(o.id); await load(); }} />
                : <p className="mt-2">{user.role === 'buyer'
                  ? 'To manage your own rentals, use an owner, agent or builder account. If you work for someone else, ask them to invite this email address.'
                  : 'You can create an organization once your account has been approved.'}</p>}
            </div>
          ) : org?.status === 'suspended' && org.role !== 'admin' && !platform ? (
            <LoadError title={`${org.name} is suspended`} message="Contact RNI support to have it reactivated." />
          ) : (
            <motion.div key={`${org?.id}${pathname}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
              <Outlet context={{ me, org, reload: load, properties, reloadProperties }} />
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
