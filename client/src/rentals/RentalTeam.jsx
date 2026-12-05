import { useCallback, useEffect, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import api, { errFields, errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, PageLoader } from '../components/ui.jsx';
import { Plus, Users } from '../components/Icons.jsx';
import { ROLES, ROLE_HELP } from '../utils/rental.js';

const STATUS = { invited: ['Invited', 'badge-amber'], active: ['Active', 'badge-green'], disabled: ['Disabled', 'badge-red'] };

function MemberDialog({ org, member, properties, onClose, onDone }) {
  const [form, setForm] = useState({ email: member?.email || '', role: member?.role || 'manager', all: member?.all_properties || false, ids: member?.property_ids || [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  const url = `/rentals/organizations/${org.id}/members`;

  async function run(work, message) {
    setBusy(true);
    setError('');
    setFields({});
    try { await work(); await onDone(message); } catch (e) { setError(errMsg(e)); setFields(errFields(e)); setBusy(false); }
  }
  const access = { role: form.role, all_properties: form.all, property_ids: form.all ? [] : form.ids };
  const save = (e) => {
    e.preventDefault();
    run(() => (member ? api.put(`${url}/${member.id}`, access) : api.post(url, { email: form.email, ...access })), member ? 'Access saved' : 'Invitation created');
  };
  const toggle = (id) => setForm({ ...form, ids: form.ids.includes(id) ? form.ids.filter((x) => x !== id) : [...form.ids, id] });

  return (
    <Modal title={member ? `Access for ${member.name || member.email}` : 'Invite a team member'} onClose={() => !busy && onClose()}>
      <form className="stack" onSubmit={save} noValidate>
        <Notice type="err">{error}</Notice>
        {!member && <Field label="Their email address" required error={fields.email} hint="They sign in to RNI with this address and accept under Rental Management. No email is sent."><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>}
        <Field label="Role" required hint={ROLE_HELP[form.role]}>
          <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{Object.keys(ROLE_HELP).map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</select>
        </Field>
        <fieldset className="rn-pick">
          <legend>Properties</legend>
          <label><input type="checkbox" checked={form.all} onChange={(e) => setForm({ ...form, all: e.target.checked })} /> All properties, including future ones</label>
          {!form.all && properties.map((p) => <label key={p.id}><input type="checkbox" checked={form.ids.includes(p.id)} onChange={() => toggle(p.id)} /> {p.name}</label>)}
          {!form.all && !form.ids.length && <p className="tiny muted">With nothing selected they will see no property.</p>}
        </fieldset>
        <div className="row wrap rn-dialog-foot">
          {member && (
            <>
              <button type="button" className="btn btn-outline rn-danger" disabled={busy} onClick={() => run(() => api.delete(`${url}/${member.id}`), 'Removed from the team')}>Remove</button>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => run(() => api.put(`${url}/${member.id}`, { disabled: member.status !== 'disabled' }), member.status === 'disabled' ? 'Access restored' : 'Access disabled')}>
                {member.status === 'disabled' ? 'Enable' : 'Disable'}
              </button>
            </>
          )}
          <span className="rn-grow" />
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : member ? 'Save' : 'Invite'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function RentalTeam() {
  const { org, properties } = useOutletContext();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null);
  const allowed = org.permissions.includes('members.manage');
  const load = useCallback(() => api.get(`/rentals/organizations/${org.id}/members`)
    .then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errMsg(e))), [org.id]);
  useEffect(() => { if (allowed) { setData(null); load(); } }, [load, allowed]);

  if (!allowed) return <Navigate to="/rentals" replace />;
  if (error && !data) return <LoadError title="We could not load the team" message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading the team…" />;

  const names = (m) => (m.all_properties ? 'All properties' : properties.filter((p) => m.property_ids.includes(p.id)).map((p) => p.name).join(', ') || 'None');

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div><h2>Team</h2><p className="muted small">Owner: {data.owner.name} ({data.owner.email})</p></div>
        <button type="button" className="btn btn-primary" onClick={() => setDialog({})}><Plus /> Invite</button>
      </div>
      {data.data.length === 0 ? <Empty icon={Users} title="No team members yet">Invite managers, wardens and other staff, and choose the properties each can see.</Empty> : (
        <section className="card rn-table-wrap">
          <table className="tbl rn-tbl">
            <thead><tr><th>Person</th><th>Role</th><th>Properties</th><th>Status</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {data.data.map((m) => (
                <tr key={m.id}>
                  <td><b>{m.name || m.email}</b>{m.name && <div className="tiny muted">{m.email}</div>}</td>
                  <td>{ROLES[m.role]}</td>
                  <td>{names(m)}</td>
                  <td><span className={`badge ${STATUS[m.status][1]}`}>{STATUS[m.status][0]}</span></td>
                  <td><button type="button" className="btn btn-sm btn-outline" onClick={() => setDialog({ member: m })}>Manage</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {dialog && <MemberDialog org={org} member={dialog.member} properties={properties} onClose={() => setDialog(null)}
                               onDone={async (message) => { toast.success(message); setDialog(null); await load(); }} />}
    </div>
  );
}
