import { useCallback, useEffect, useState } from 'react';
import api, { errMsg, errFields } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import { timeAgo, EMPLOYMENT_STATUS, ACTIVITY_STATUS } from '../../../utils/format.js';
import { Users, Plus, Edit, Lock, Search } from '../../../components/Icons.jsx';
import TelecallingTabs from './TelecallingTabs.jsx';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const EMPTY_FORM = { name: '', email: '', phone: '', superfone_phone: '', superfone_user_id: '' };
const PAGE_SIZE = 20;

const CHANGES = {
  suspend: { label: 'Suspend', done: 'suspended', warning: 'They are signed out at once and cannot sign in until activated.' },
  deactivate: { label: 'Deactivate', done: 'deactivated', warning: 'Use this for a long absence. They cannot sign in until activated.' },
  terminate: { label: 'Terminate', done: 'terminated', warning: 'Their login ends at once. Their records and history are kept, and they can be activated again later.' },
  activate: { label: 'Activate', done: 'activated', warning: 'They will be able to sign in again.' },
};

/** Which changes make sense from each employment status. */
const AVAILABLE = {
  invited: ['suspend', 'deactivate', 'terminate'],
  active: ['suspend', 'deactivate', 'terminate'],
  inactive: ['activate', 'suspend', 'terminate'],
  suspended: ['activate', 'deactivate', 'terminate'],
  terminated: ['activate'],
};

export default function AdminTelecallingTeam() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [waiting, setWaiting] = useState(0); // leads of terminated telecallers nobody has taken
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState(null); // employee being edited, or 'new'
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [change, setChange] = useState(null); // { verb, row, reason }
  const [issued, setIssued] = useState(null); // a temporary password, shown this once

  const load = useCallback(() => api
    .get('/telecalling/employees', { params: { page, limit: PAGE_SIZE, q: q || undefined, status: status || undefined } })
    .then((r) => { setRows(r.data.data); setTotal(r.data.meta.total); setWaiting(r.data.meta.waiting_for_handover); setLoadError(''); })
    .catch((e) => setLoadError(errMsg(e))), [page, q, status]);
  useEffect(() => { load(); }, [load]);

  const open = (row) => {
    setForm(row === 'new' ? EMPTY_FORM : {
      name: row.name, email: row.email, phone: row.phone,
      superfone_phone: row.superfone_phone || '', superfone_user_id: row.superfone_user_id || '',
      working_days: row.working_days, work_start: row.work_start, work_end: row.work_end, capacity: row.capacity,
    });
    setError(''); setErrors({});
    setEditing(row);
  };
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(''); setErrors({});
    const { email, ...changes } = form;
    try {
      if (editing === 'new') {
        const { data } = await api.post('/telecalling/employees', { ...changes, email });
        setIssued({ title: 'Telecaller added', employee: data.data, ...data.meta });
      } else {
        await api.put(`/telecalling/employees/${editing.id}`, { ...changes, capacity: Number(changes.capacity) });
        toast.success('Telecaller updated');
      }
      setEditing(null);
      load();
    } catch (err) {
      setError(errMsg(err));
      setErrors(errFields(err));
    } finally {
      setBusy(false);
    }
  }

  async function applyChange(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const { verb, row, reason } = change;
    try {
      const { data } = await api.post(`/telecalling/employees/${row.id}/${verb}`, { reason: reason.trim() || undefined });
      toast.success(`${row.name} ${CHANGES[verb].done}`);
      if (data.handover && data.released) {
        toast.success(`${data.handover.assigned} lead(s) handed to other telecallers`);
      } else if (data.released) toast.success(`${data.released} open lead(s) returned to the queue`);
      if (data.meta) setIssued({ title: 'New temporary password', employee: data.data, ...data.meta });
      setChange(null);
      load();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(row) {
    if (!window.confirm(`Reset ${row.name}'s password? They are signed out and get a new temporary password.`)) return;
    try {
      const { data } = await api.post(`/telecalling/employees/${row.id}/reset-password`);
      setIssued({ title: 'Password reset', employee: data.data, ...data.meta });
    } catch (err) { toast.error(errMsg(err)); }
  }

  if (loadError && rows === null) return <LoadError title="We could not load the telecalling team" message={loadError} onRetry={load} />;
  if (rows === null) return <PageLoader label="Loading the telecalling team…" />;

  const filtered = !!(q || status);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <TelecallingTabs />
      <div className="row-between">
        <div>
          <h2>Telecalling Team</h2>
          <p className="muted small mt-1">RNI&rsquo;s internal telecallers · {total} {filtered ? 'matching' : 'in total'}</p>
        </div>
        <button className="btn btn-primary" onClick={() => open('new')}><Plus /> Add telecaller</button>
      </div>

      {loadError && <Notice type="err">{loadError}</Notice>}
      {waiting > 0 && (
        <Notice type="info">
          {waiting} lead(s) of a terminated telecaller are waiting in the queue. Nobody can take them yet (outside working
          hours, or everyone is at capacity). They are handed over as soon as someone can, or you can assign them in the Lead queue.
        </Notice>
      )}

      <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); setPage(1); setQ(search.trim()); }}>
        <div className="input-icon" style={{ flex: 1, minWidth: 220 }}>
          <Search />
          <input className="input" aria-label="Search telecallers" placeholder="Search by name, email or phone"
                 value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input" aria-label="Employment status" style={{ width: 'auto' }} value={status}
                onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
          <option value="">All statuses</option>
          {Object.entries(EMPLOYMENT_STATUS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
        </select>
        <button className="btn btn-outline">Search</button>
      </form>

      {rows.length === 0 ? (
        <Empty icon={Users} title={filtered ? 'No telecallers match' : 'No telecallers yet'}>
          {filtered ? 'Try a different search or status.' : 'Add the people on RNI’s telecalling team. Each gets their own staff sign-in.'}
        </Empty>
      ) : (
        <div className="card table-wrap">
          <table className="tbl tbl-tight">
            <thead>
              <tr><th>Telecaller</th><th>Superfone number</th><th>Employment</th><th>Activity</th><th>Open leads</th><th>Last sign-in</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="nm">{r.name}</div>
                    <div className="tiny muted">{r.email} · {r.phone}</div>
                  </td>
                  <td className="small">{r.superfone_phone || <span className="muted">Not mapped</span>}</td>
                  <td><span className={`badge ${EMPLOYMENT_STATUS[r.employment_status].cls}`}>{EMPLOYMENT_STATUS[r.employment_status].label}</span></td>
                  <td className="small">{ACTIVITY_STATUS[r.activity_status]}</td>
                  <td className="small">{r.open_leads}</td>
                  <td className="muted small nowrap">{r.last_login_at ? timeAgo(r.last_login_at) : 'Never'}</td>
                  <td>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap', minWidth: 190 }}>
                      <button className="btn btn-xs btn-outline" title="Edit" aria-label={`Edit ${r.name}`} onClick={() => open(r)}><Edit /></button>
                      {['invited', 'active'].includes(r.employment_status) && (
                        <button className="btn btn-xs btn-outline" title="Issue a new temporary password" aria-label={`Reset password of ${r.name}`} onClick={() => resetPassword(r)}><Lock /></button>
                      )}
                      {AVAILABLE[r.employment_status].map((verb) => (
                        <button key={verb} className={`btn btn-xs ${verb === 'terminate' ? 'btn-danger' : 'btn-outline'}`}
                                onClick={() => { setError(''); setChange({ verb, row: r, reason: '' }); }}>
                          {CHANGES[verb].label}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pages={Math.ceil(total / PAGE_SIZE)} onChange={setPage} />

      {editing && (
        <Modal title={editing === 'new' ? 'Add telecaller' : `Edit ${editing.name}`} onClose={() => setEditing(null)}
               footer={
                 <>
                   <button className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
                   <button className="btn btn-primary" form="telecaller-form" disabled={busy}>
                     {busy ? <><span className="spinner" /> Saving…</> : editing === 'new' ? 'Add telecaller' : 'Save changes'}
                   </button>
                 </>
               }>
          <form id="telecaller-form" onSubmit={submit} className="stack" style={{ gap: 14 }}>
            {error && <Notice type="err">{error}</Notice>}
            <Field label="Full name" required error={errors.name}>
              <input className="input" value={form.name} onChange={set('name')} required />
            </Field>
            {editing === 'new' && (
              <Field label="Email" required error={errors.email} hint="This is their login.">
                <input type="email" className="input" value={form.email} onChange={set('email')} required />
              </Field>
            )}
            <Field label="Phone" required error={errors.phone} hint="10 digit mobile number">
              <input className="input" inputMode="numeric" value={form.phone} onChange={set('phone')} required />
            </Field>
            <Field label="Superfone number" error={errors.superfone_phone} hint="The number their Superfone account uses. Click-to-call needs it.">
              <input className="input" inputMode="numeric" value={form.superfone_phone} onChange={set('superfone_phone')} />
            </Field>
            <Field label="Superfone user ID" error={errors.superfone_user_id} hint="Optional. Fill in only if Superfone gave you one.">
              <input className="input" value={form.superfone_user_id} onChange={set('superfone_user_id')} />
            </Field>
            {editing !== 'new' && (
              <>
                <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend className="strong small">Working days (India time)</legend>
                  <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                    {DAYS.map((label, day) => (
                      <label key={label} className="checkline">
                        <input type="checkbox" checked={form.working_days.includes(day)}
                               onChange={(e) => setForm((f) => ({ ...f, working_days: e.target.checked ? [...f.working_days, day] : f.working_days.filter((d) => d !== day) }))} />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="grid g-2" style={{ gap: 10 }}>
                  <Field label="Starts"><input type="time" className="input" value={form.work_start} onChange={set('work_start')} required /></Field>
                  <Field label="Ends" error={errors.work_end}><input type="time" className="input" value={form.work_end} onChange={set('work_end')} required /></Field>
                </div>
                <Field label="Most open leads at once" error={errors.capacity} hint="Automatic assignment stops here. You can still assign more by hand.">
                  <input type="number" className="input" min={0} max={1000} value={form.capacity} onChange={set('capacity')} required />
                </Field>
              </>
            )}
          </form>
        </Modal>
      )}

      {change && (
        <Modal title={`${CHANGES[change.verb].label} ${change.row.name}?`} onClose={() => setChange(null)}
               footer={
                 <>
                   <button className="btn btn-outline" onClick={() => setChange(null)}>Cancel</button>
                   <button className={`btn ${change.verb === 'terminate' ? 'btn-danger' : 'btn-primary'}`} form="change-form" disabled={busy}>
                     {CHANGES[change.verb].label}
                   </button>
                 </>
               }>
          <form id="change-form" onSubmit={applyChange} className="stack" style={{ gap: 12 }}>
            {error && <Notice type="err">{error}</Notice>}
            <p>{CHANGES[change.verb].warning}</p>
            {change.verb === 'terminate' && (
              <>
                <p>
                  Their {change.row.open_leads} open lead(s) and follow-ups go to other telecallers who are at work and have
                  room; the rest wait in the queue. Converted and lost leads stay on their record. Activating them again does
                  not bring leads back.
                </p>
                <p className="small muted">Also remove them in your Superfone account. This system cannot do that.</p>
              </>
            )}
            {change.verb === 'deactivate' && <p>Their {change.row.open_leads} open lead(s) return to the queue.</p>}
            <Field label="Reason" required={change.verb !== 'activate'} hint="Recorded in the audit log.">
              <textarea className="input" rows={3} maxLength={500} minLength={change.verb === 'activate' ? undefined : 3}
                        required={change.verb !== 'activate'} value={change.reason}
                        onChange={(e) => setChange((c) => ({ ...c, reason: e.target.value }))} />
            </Field>
          </form>
        </Modal>
      )}

      {issued && (
        <Modal title={issued.title} onClose={() => setIssued(null)}
               footer={
                 <>
                   <button className="btn btn-outline" onClick={() => navigator.clipboard?.writeText(issued.temporaryPassword)
                     .then(() => toast.success('Password copied'), () => toast.error('Could not copy. Select it instead.'))}>
                     Copy password
                   </button>
                   <button className="btn btn-primary" onClick={() => setIssued(null)}>Done</button>
                 </>
               }>
          <p className="mb-2">Share these sign-in details with <b>{issued.employee.name}</b> privately:</p>
          <div className="card card-p stack" style={{ gap: 6 }}>
            <div className="row-between"><span className="muted small">Sign in at</span><b>Staff sign-in page</b></div>
            <div className="row-between"><span className="muted small">Email</span><b>{issued.employee.email}</b></div>
            <div className="row-between"><span className="muted small">Temporary password</span><code style={{ userSelect: 'all' }}>{issued.temporaryPassword}</code></div>
          </div>
          <p className="tiny muted mt-2">
            This is the only time it is shown. It works until {new Date(issued.expiresAt).toLocaleString('en-IN')}, and
            must be changed at first sign-in.
          </p>
        </Modal>
      )}
    </div>
  );
}
