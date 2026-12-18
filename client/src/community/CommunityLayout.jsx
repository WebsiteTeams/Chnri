// The Community's three columns. Verified accounts are members; everyone else
// is a guest who can read the posts.
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Avatar, LoadError, PageLoader, Notice } from '../components/ui.jsx';
import FairaBadge from '../components/faira/FairaBadge.jsx';
import { Home, Users, Handshake, Document, Star, Bell, Settings } from '../components/Icons.jsx';
import { ROLE_LABEL } from '../utils/format.js';

const NAV = [
  { to: '/community', label: 'Community Home', icon: Home, end: true },
  { to: '/community/members', label: 'Explore Members', icon: Users },
  { to: '/community/connections', label: 'My Connections', icon: Handshake, count: 'pending_requests' },
  { to: '/community/my-posts', label: 'My Posts', icon: Document },
  { to: '/community/saved', label: 'Saved Posts', icon: Star },
  { to: '/community/notifications', label: 'Notifications', icon: Bell, count: 'unread' },
  { to: '/community/settings', label: 'Profile & Privacy', icon: Settings },
];

// where each kind of account finishes being verified
const VERIFY = { agent: '/dashboard/agent/verification', builder: '/dashboard/builder/verification', service: '/dashboard/service/verification', owner: '/dashboard' };

function Faces({ title, people }) {
  if (!people?.length) return null;
  return (
    <section className="card card-p">
      <h2 className="cm-h">{title}</h2>
      <ul className="cm-side-people">
        {people.map((p) => (
          <li key={p.id}>
            <Avatar src={p.avatar_url} name={p.name} />
            <div>
              <Link to={`/community/members/${p.id}`}>{p.name}</Link>
              <span className="tiny muted">{p.designation || ROLE_LABEL[p.role]}</span>
              <FairaBadge member={p.faira} compact />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function CommunityLayout() {
  const { user, ready } = useAuth();
  const { pathname } = useLocation();
  const [me, setMe] = useState(null);
  const [highlights, setHighlights] = useState(null);
  const [blocked, setBlocked] = useState('');
  const [error, setError] = useState('');

  const refresh = () => api.get('/community/me')
    .then((r) => { setMe(r.data.data); setError(''); })
    .catch((e) => {
      if (e.response?.data?.code === 'COMMUNITY_UNVERIFIED') setBlocked(errMsg(e));
      else setError(errMsg(e));
    });

  // staff accounts have no membership to ask about
  const canJoin = !!user && !['employee', 'telecaller'].includes(user.role);
  useEffect(() => { if (canJoin) refresh(); }, [pathname, canJoin]);
  useEffect(() => {
    if (me && !highlights) api.get('/community/highlights').then((r) => setHighlights(r.data.data)).catch(() => {});
  }, [me, highlights]);

  if (!ready) return <div className="container section"><PageLoader /></div>;
  // a guest: not signed in, not yet verified, or a staff account
  const guest = !canJoin || !!blocked;
  if (!guest && !me) return <div className="container section">{error ? <LoadError message={error} onRetry={refresh} /> : <PageLoader />}</div>;
  const member = guest ? null : me;
  const nav = guest ? NAV.slice(0, 3) : NAV;

  return (
    <div className="container cm-layout">
      <nav className="cm-left" aria-label="Community">
        {nav.map(({ to, label, icon: Icon, end, count }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}>
            <Icon /> <span>{label}</span>
            {count && member?.[count] > 0 && <b className="cm-count">{member[count]}</b>}
          </NavLink>
        ))}
      </nav>

      <div className="cm-main stack">
        {member?.suspended && <Notice type="err">Your Community posting is suspended{member.suspended.reason ? `: ${member.suspended.reason}` : ''}. You can still read.</Notice>}
        {blocked && (
          <Notice>
            {blocked} You can read the posts meanwhile.
            {VERIFY[user.role] && <> <Link to={VERIFY[user.role]}>Check my verification</Link></>}
          </Notice>
        )}
        <Outlet context={{ me: member, refresh, highlights: member ? highlights : null }} />
      </div>

      <aside className="cm-right stack">
        {!user && (
          <section className="card card-p">
            <h2 className="cm-h">Join the Community</h2>
            <p className="small muted">Sign in to connect with members, comment and share your own posts.</p>
            <div className="cm-member-actions">
              <Link className="btn btn-sm btn-primary" to={`/login?next=${encodeURIComponent(pathname)}`}>Sign in</Link>
              <Link className="btn btn-sm btn-outline" to="/register">Register</Link>
            </div>
          </section>
        )}
        {highlights && (
          <>
            <Faces title="Suggested Members" people={highlights.suggested} />
            <Faces title="FAIRA Verified Professionals" people={highlights.professionals} />
            {highlights.topics.length > 0 && (
              <section className="card card-p">
                <h2 className="cm-h">Trending Topics</h2>
                <div className="cm-tags">{highlights.topics.map((t) => <Link key={t.tag} to={`/community?tag=${t.tag}`}>#{t.tag} <span className="muted">{t.count}</span></Link>)}</div>
              </section>
            )}
          </>
        )}
        <section className="card card-p">
          <h2 className="cm-h">Community Guidelines</h2>
          <ul className="cm-rules">
            <li>Be respectful. No harassment or personal attacks.</li>
            <li>Share accurate property and market information.</li>
            <li>No spam or repeated advertising.</li>
            <li>Do not post anyone’s private details or documents.</li>
            <li>Posts are reviewed before they appear.</li>
          </ul>
        </section>
      </aside>
    </div>
  );
}
