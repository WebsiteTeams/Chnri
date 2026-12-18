// Community notifications, and what a member chooses to show.
import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Empty, Field, LoadError } from '../components/ui.jsx';
import { Bell } from '../components/Icons.jsx';
import { timeAgo } from '../utils/format.js';
import usePaged from './usePaged.js';

export function Notifications() {
  const { refresh } = useOutletContext();
  const toast = useToast();
  const list = usePaged('/community/notifications');

  async function markRead(id) {
    try {
      await api.post('/community/notifications/read', id ? { id } : {});
      refresh();
      list.reload();
    } catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <>
      <div className="row-between">
        <h1 className="cm-title">Notifications</h1>
        {list.rows?.some((n) => !n.read) && <button type="button" className="btn btn-sm btn-outline" onClick={() => markRead()}>Mark all as read</button>}
      </div>
      {list.error && !list.rows && <LoadError message={list.error} onRetry={list.reload} />}
      {!list.rows && !list.error && <div className="skel skel-card" />}
      {list.rows?.length === 0 && <Empty icon={Bell} title="No notifications yet" />}
      {list.rows?.length > 0 && (
        <ul className="card cm-notes">
          {list.rows.map((n) => (
            <li key={n.id} className={n.read ? '' : 'unread'}>
              <div>
                {n.link ? <Link to={n.link} onClick={() => !n.read && markRead(n.id)}><b>{n.title}</b></Link> : <b>{n.title}</b>}
                {n.body && <p className="small">{n.body}</p>}
                <span className="tiny muted">{timeAgo(n.created_at)}</span>
              </div>
              {!n.read && <button type="button" className="btn btn-xs btn-ghost" onClick={() => markRead(n.id)}>Mark read</button>}
            </li>
          ))}
        </ul>
      )}
      {list.hasMore && <button type="button" className="btn btn-outline" disabled={list.loading} onClick={list.more}>Load more</button>}
    </>
  );
}

export function Settings() {
  const { me, refresh } = useOutletContext();
  const toast = useToast();
  const [form, setForm] = useState(me.settings);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const check = (key, label) => <label className="checkline"><input type="checkbox" checked={form[key]} onChange={set(key)} /> {label}</label>;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put('/community/me', form);
      await refresh();
      toast.success('Saved');
    } catch (err) { toast.error(errMsg(err)); }
    finally { setBusy(false); }
  }

  return (
    <>
      <h1 className="cm-title">Community profile and privacy</h1>
      <form className="card card-p stack" onSubmit={save}>
        <p className="small muted">Your name, photo, company and city come from your RNI account. Your phone number, email and documents are never shown here.</p>
        <Field label="Designation"><input className="input" maxLength={80} value={form.designation} onChange={set('designation')} /></Field>
        <Field label="Short bio"><textarea className="textarea" rows={4} maxLength={600} value={form.bio} onChange={set('bio')} /></Field>
        {!me.is_admin && check('listed', 'Show me in Explore Members and suggestions')}
        {check('show_location', 'Show my city and locality')}
        {check('notify_likes', 'Notify me when someone likes my post')}
        <div><button className="btn btn-primary" disabled={busy}>Save</button></div>
      </form>
    </>
  );
}
