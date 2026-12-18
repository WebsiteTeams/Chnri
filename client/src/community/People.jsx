// Explore Members, a member's profile and My Connections.
import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Avatar, Empty, LoadError } from '../components/ui.jsx';
import FairaBadge from '../components/faira/FairaBadge.jsx';
import { MapPin, Users } from '../components/Icons.jsx';
import { ROLE_LABEL } from '../utils/format.js';
import { MEMBER_ROLES } from '../utils/community.js';
import PostCard from './PostCard.jsx';
import usePaged from './usePaged.js';

/** Connect, cancel, accept, reject or remove, whichever applies. */
export function ConnectButtons({ person, me, onChange }) {
  const toast = useToast();
  const [link, setLink] = useState(person.connection);
  const [busy, setBusy] = useState(false);
  useEffect(() => setLink(person.connection), [person]);
  if (me.is_admin || person.id === me.profile.id) return null;

  async function run(request, next, message) {
    setBusy(true);
    try {
      const r = await request();
      setLink({ state: next, id: r.data.data.id || link.id });
      toast.success(message);
      onChange?.();
    } catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); }
  }
  const act = (action, next, message) => run(() => api.post(`/community/connections/${link.id}/${action}`), next, message);
  const button = (label, onClick, cls = 'btn-outline') => <button type="button" className={`btn btn-sm ${cls}`} disabled={busy} onClick={onClick}>{label}</button>;

  if (link.state === 'connected') {
    return (
      <>
        <span className="badge badge-green">Connected</span>
        {button('Remove', () => window.confirm(`Remove ${person.name} from your connections?`) && act('remove', 'none', 'Connection removed'), 'btn-ghost')}
      </>
    );
  }
  if (link.state === 'sent') {
    return <><span className="badge badge-amber">Request sent</span>{button('Cancel', () => act('cancel', 'none', 'Request cancelled'), 'btn-ghost')}</>;
  }
  if (link.state === 'received') {
    return <>{button('Accept', () => act('accept', 'connected', 'You are now connected'), 'btn-primary')}{button('Reject', () => act('reject', 'none', 'Request rejected'))}</>;
  }
  return button('Connect', () => run(() => api.post('/community/connections', { user_id: person.id }), 'sent', 'Request sent'), 'btn-primary');
}

export function MemberCard({ person, me, onChange }) {
  return (
    <article className="card card-p cm-member">
      <Avatar src={person.avatar_url} name={person.name} size="avatar-lg" />
      <h3><Link to={`/community/members/${person.id}`}>{person.name}</Link></h3>
      <FairaBadge member={person.faira} compact />
      <div className="small">{person.designation || ROLE_LABEL[person.role]}</div>
      <div className="tiny muted">{[ROLE_LABEL[person.role], person.company].filter(Boolean).join(' · ')}</div>
      {person.location && <div className="tiny muted cm-loc"><MapPin /> {person.location}</div>}
      {person.bio && <p className="small cm-bio">{person.bio}</p>}
      <div className="cm-member-actions">
        <Link to={`/community/members/${person.id}`} className="btn btn-sm btn-ghost">View Profile</Link>
        <ConnectButtons person={person} me={me} onChange={onChange} />
      </div>
    </article>
  );
}

function MemberGrid({ list, me, empty, onChange }) {
  if (list.error && !list.rows) return <LoadError message={list.error} onRetry={list.reload} />;
  if (!list.rows) return <div className="cm-members" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="skel skel-card" />)}</div>;
  if (!list.rows.length) return empty;
  return (
    <>
      <div className="cm-members">{list.rows.map((p) => <MemberCard key={p.id} person={p} me={me} onChange={onChange} />)}</div>
      {list.hasMore && <button type="button" className="btn btn-outline" disabled={list.loading} onClick={list.more}>{list.loading ? 'Loading…' : 'Load more'}</button>}
    </>
  );
}

export function Members() {
  const { me } = useOutletContext();
  const [query, setQuery] = useSearchParams();
  const fields = ['q', 'role', 'location', 'category', 'faira'];
  const applied = Object.fromEntries(fields.map((f) => [f, query.get(f) || undefined]));
  const [form, setForm] = useState(() => Object.fromEntries(fields.map((f) => [f, query.get(f) || ''])));
  const list = usePaged('/community/members', applied);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? (e.target.checked ? '1' : '') : e.target.value }));
  const submit = (e) => { e.preventDefault(); setQuery(Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim()))); };

  return (
    <>
      <h1 className="cm-title">Explore Members</h1>
      <form className="card card-p cm-search" onSubmit={submit}>
        <input className="input" aria-label="Search by name, company or designation" placeholder="Name, company or designation" value={form.q} onChange={set('q')} />
        <select className="select" aria-label="Role" value={form.role} onChange={set('role')}>
          <option value="">All roles</option>
          {MEMBER_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
        <input className="input" aria-label="Location" placeholder="City or locality" value={form.location} onChange={set('location')} />
        <input className="input" aria-label="Professional category" placeholder="Professional category" value={form.category} onChange={set('category')} />
        <label className="checkline"><input type="checkbox" checked={form.faira === '1'} onChange={set('faira')} /> FAIRA verified</label>
        <button className="btn btn-primary">Search</button>
      </form>
      <MemberGrid list={list} me={me} empty={<Empty icon={Users} title="No members found">Try fewer filters.</Empty>} />
    </>
  );
}

const TABS = [['connected', 'My Connections'], ['received', 'Requests Received'], ['sent', 'Requests Sent']];

export function Connections() {
  const { me, refresh } = useOutletContext();
  const [query, setQuery] = useSearchParams();
  const view = TABS.some(([k]) => k === query.get('view')) ? query.get('view') : 'connected';
  const list = usePaged('/community/connections', { view });
  return (
    <>
      <h1 className="cm-title">My Connections</h1>
      <div className="cm-filters" role="group" aria-label="Show">
        {TABS.map(([key, label]) => (
          <button type="button" key={key} className={`pill ${view === key ? 'on' : ''}`} onClick={() => setQuery({ view: key })}>
            {label}{key === 'received' && me.pending_requests > 0 ? ` (${me.pending_requests})` : ''}
          </button>
        ))}
      </div>
      <MemberGrid
        list={list} me={me} onChange={() => { refresh(); list.reload(); }}
        empty={<Empty icon={Users} title={view === 'connected' ? 'No connections yet' : 'No pending requests'} action={<Link className="btn btn-primary" to="/community/members">Explore Members</Link>} />}
      />
    </>
  );
}

function MemberPosts({ id, me }) {
  const list = usePaged('/community/posts', { author: id });
  if (list.error && !list.rows) return <LoadError message={list.error} onRetry={list.reload} />;
  if (!list.rows) return <div className="skel skel-card" />;
  if (!list.rows.length) return <p className="muted small">No published posts yet.</p>;
  return (
    <div className="stack">
      {list.rows.map((p) => <PostCard key={p.id} post={p} me={me} />)}
      {list.hasMore && <button type="button" className="btn btn-outline" disabled={list.loading} onClick={list.more}>Load more</button>}
    </div>
  );
}

export function MemberProfile() {
  const { me } = useOutletContext();
  const { id } = useParams();
  const [person, setPerson] = useState(null);
  const [error, setError] = useState('');
  const load = () => {
    setError('');
    api.get(`/community/members/${id}`).then((r) => setPerson(r.data.data)).catch((e) => setError(errMsg(e)));
  };
  useEffect(load, [id]);

  if (error) return <LoadError title="This profile is not available" message={error} onRetry={load} />;
  if (!person || person.id !== id) return <div className="skel skel-card" />;
  return (
    <>
      <section className="card cm-profile">
        <div className="cm-cover" style={person.cover_url ? { backgroundImage: `url(${JSON.stringify(person.cover_url)})` } : undefined} />
        <div className="card-p">
          <Avatar src={person.avatar_url} name={person.name} size="avatar-xl" />
          <h1 className="cm-title">{person.name}</h1>
          <FairaBadge member={person.faira} />
          <div>{[person.designation || ROLE_LABEL[person.role], person.company].filter(Boolean).join(' · ')}</div>
          <div className="tiny muted">{[ROLE_LABEL[person.role], person.location].filter(Boolean).join(' · ')} · {person.connection_count} connections</div>
          {person.bio && <p className="cm-content">{person.bio}</p>}
          <div className="cm-member-actions">
            {person.connectable && <ConnectButtons person={person} me={me} />}
            {person.mine && <Link to="/community/settings" className="btn btn-sm btn-outline">Edit what others see</Link>}
          </div>
        </div>
      </section>
      {person.connections.length > 0 && (
        <section className="card card-p">
          <h2 className="cm-h">Connections</h2>
          <div className="cm-faces">
            {person.connections.map((c) => (
              <Link key={c.id} to={`/community/members/${c.id}`}><Avatar src={c.avatar_url} name={c.name} /><span className="tiny">{c.name}</span></Link>
            ))}
          </div>
        </section>
      )}
      <h2 className="cm-h">Posts</h2>
      <MemberPosts id={id} me={me} />
    </>
  );
}
