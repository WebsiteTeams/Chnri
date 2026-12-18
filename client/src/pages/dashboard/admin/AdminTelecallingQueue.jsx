import { useCallback, useEffect, useState } from 'react';
import api, { errMsg, errFields } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import { timeAgo, TELECALLING_STATUS, CHANNEL_LABEL } from '../../../utils/format.js';
import { StatusBadge, TriggerBadge } from '../telecalling/common.jsx';
import LeadHistory from '../telecalling/LeadHistory.jsx';
import LeadFilters from '../telecalling/LeadFilters.jsx';
import ReassignPanel from '../telecalling/ReassignPanel.jsx';
import { Inbox, Plus, Search } from '../../../components/Icons.jsx';
import TelecallingTabs from './TelecallingTabs.jsx';
import { CallList, PhoneSystemModal } from './TelecallingCalls.jsx';

const PAGE_SIZE = 20;
const EMPTY_LEAD = { name: '', phone: '', email: '', message: '', consent: false };
const METHOD = { manual: 'Assigned by hand', 'round-robin': 'Assigned in turn', released: 'Returned to the queue' };
const NO_REASSIGN = ['not-interested', 'converted', 'lost'];

export default function AdminTelecallingQueue() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [team, setTeam] = useState([]);
  const [auto, setAuto] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ q: '', status: '', assignee: '', trigger: '', from: '', to: '' });
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState([]);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(null);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const [history, setHistory] = useState(null); // { lead, rows, work, calls }
  const [phone, setPhone] = useState(false);

  const load = useCallback(() => api
    .get('/telecalling/leads', { params: { page, limit: PAGE_SIZE, q: filters.q || undefined, status: filters.status || undefined, assignee: filters.assignee || undefined,
      trigger: filters.trigger || undefined, from: filters.from || undefined, to: filters.to || undefined } })
    .then((r) => { setRows(r.data.data); setTotal(r.data.meta.total); setPicked([]); setLoadError(''); })
    .catch((e) => setLoadError(errMsg(e))), [page, filters]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api.get('/telecalling/employees', { params: { status: 'active', limit: 100 } }).then((r) => setTeam(r.data.data)).catch((e) => toast.error(errMsg(e)));
    api.get('/telecalling/settings').then((r) => setAuto(r.data.data.auto_assign)).catch((e) => toast.error(errMsg(e)));
  }, [toast]);

  const filter = (patch) => { setPage(1); setFilters((f) => ({ ...f, ...patch })); };

  /** Runs a change, says what happened and reloads. */
  async function run(action) {
    setBusy(true);
    try { await action(); await load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  const assign = () => run(async () => {
    const { data } = await api.post('/telecalling/assignments', { lead_ids: picked, employee_id: target === 'queue' ? null : target });
    toast.success(`${data.data.changed} lead(s) updated`);
    if (data.data.skipped.length) toast.error(`${data.data.skipped.length} skipped: ${data.data.skipped[0].message}`);
  });

  const assignInTurn = () => run(async () => {
    const { data } = await api.post('/telecalling/assignments/auto');
    const { assigned, waiting, busy: running } = data.data;
    if (running) toast.error('Leads are being assigned right now. Try again in a moment.');
    else if (!assigned && waiting) toast.error('Nobody could take a lead. Check working hours, capacity and that a telecaller is active.');
    else toast.success(`${assigned} assigned, ${waiting} still waiting`);
  });

  const switchAuto = (on) => run(async () => {
    await api.put('/telecalling/settings', { auto_assign: on });
    setAuto(on);
    toast.success(on ? 'New leads are now assigned automatically' : 'Automatic assignment is off');
  });

  async function addLead(e) {
    e.preventDefault();
    setBusy(true); setError(''); setErrors({});
    try {
      await api.post('/telecalling/leads', adding);
      setAdding(null);
      toast.success('Lead added to the queue');
      load();
    } catch (err) { setError(errMsg(err)); setErrors(errFields(err)); } finally { setBusy(false); }
  }

  const showHistory = (lead) => Promise.all([api.get(`/telecalling/leads/${lead.id}/history`), api.get(`/telecalling/leads/${lead.id}/timeline`), api.get(`/telecalling/leads/${lead.id}/calls`)])
    .then(([assignments, view, calls]) => setHistory({ lead, rows: assignments.data.data, ...view.data.data, calls: calls.data.data }))
    .catch((e) => toast.error(errMsg(e)));

  const reopen = (lead) => {
    const reason = window.prompt(`Why reopen ${lead.name}?`);
    if (reason === null) return;
    run(async () => {
      await api.post(`/telecalling/leads/${lead.id}/reopen`, { reason });
      toast.success('Lead reopened');
    });
  };

  if (loadError && rows === null) return <LoadError title="We could not load the lead queue" message={loadError} onRetry={load} />;
  if (rows === null) return <PageLoader label="Loading the lead queue…" />;

  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const set = (key) => (e) => setAdding((f) => ({ ...f, [key]: e.target.value }));
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <TelecallingTabs />
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2>Lead queue</h2>
          <p className="muted small mt-1">
            {total} {filtered ? 'matching' : 'in the queue'} · general contact enquiries and enquiries on RNI-managed listings, where the customer agreed to be contacted
          </p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-outline" onClick={assignInTurn} disabled={busy}>Assign waiting leads in turn</button>
          <button className="btn btn-primary" onClick={() => { setError(''); setErrors({}); setAdding(EMPTY_LEAD); }}><Plus /> Add lead</button>
        </div>
      </div>

      {auto !== null && (
        <label className="checkline">
          <input type="checkbox" checked={auto} disabled={busy} onChange={(e) => switchAuto(e.target.checked)} />
          Assign new leads automatically, in turn
        </label>
      )}
      {loadError && <Notice type="err">{loadError}</Notice>}

      <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); filter({ q: search.trim() }); }}>
        <div className="input-icon" style={{ flex: 1, minWidth: 200 }}>
          <Search />
          <input className="input" aria-label="Search leads" placeholder="Search by name, phone or lead ID" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input" style={{ width: 'auto' }} aria-label="Lead status" value={filters.status} onChange={(e) => filter({ status: e.target.value })}>
          <option value="">All statuses</option>
          {Object.entries(TELECALLING_STATUS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
        </select>
        <select className="input" style={{ width: 'auto' }} aria-label="Assigned to" value={filters.assignee} onChange={(e) => filter({ assignee: e.target.value })}>
          <option value="">Anyone</option>
          <option value="unassigned">Unassigned</option>
          {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <LeadFilters filters={filters} onChange={filter} />
        <button className="btn btn-outline">Search</button>
        <button type="button" className="btn btn-ghost" onClick={() => setPhone(true)}>Calls with no lead</button>
      </form>

      {picked.length > 0 && (
        <div className="card card-p row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="strong small">{picked.length} selected</span>
          <select className="input" style={{ width: 'auto' }} aria-label="Give selected leads to" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Give to…</option>
            {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="queue">Back to the queue</option>
          </select>
          <button className="btn btn-sm btn-primary" onClick={assign} disabled={!target || busy}>Apply</button>
        </div>
      )}

      {rows.length === 0 ? (
        <Empty icon={Inbox} title={filtered ? 'No leads match' : 'The queue is empty'}>
          {filtered ? 'Try a different search or filter.' : 'New enquiries that belong to RNI will appear here.'}
        </Empty>
      ) : (
        <div className="card table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th><input type="checkbox" aria-label="Select all on this page" checked={picked.length === rows.length}
                           onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])} /></th>
                <th>Customer</th><th>About</th><th>Status</th><th>Telecaller</th><th>Arrived</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.includes(r.id)} onChange={() => toggle(r.id)} /></td>
                  <td><div className="nm">{r.name}</div><div className="tiny muted">{r.phone} · {r.code}</div></td>
                  <td className="small">{r.about || 'General enquiry'}<div className="tiny muted">{CHANNEL_LABEL[r.channel]}</div>
                    <TriggerBadge trigger={r.trigger} />
                    {r.rejection_reason && <div className="tiny muted">{r.rejection_reason}</div>}
                  </td>
                  <td>
                    <StatusBadge status={r.status} trigger={r.trigger} />
                    {r.reassigned_to && <div className="tiny muted">to {r.reassigned_to.name}</div>}
                  </td>
                  <td className="small">
                    {r.assignee?.name || <span className="muted">Unassigned</span>}
                    {r.awaiting_handover && <div className="tiny muted">Waiting for handover</div>}
                    <div className="row" style={{ gap: 4 }}>
                      <button type="button" className="btn btn-xs btn-ghost" onClick={() => showHistory(r)}>History</button>
                      {['converted', 'lost', 'reassigned'].includes(r.status) && (
                        <button type="button" className="btn btn-xs btn-outline" disabled={busy} onClick={() => reopen(r)}>Reopen</button>
                      )}
                    </div>
                  </td>
                  <td className="muted small nowrap">{timeAgo(r.queued_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pages={Math.ceil(total / PAGE_SIZE)} onChange={setPage} />

      {adding && (
        <Modal title="Add a lead" onClose={() => setAdding(null)}
               footer={<>
                 <button className="btn btn-outline" onClick={() => setAdding(null)}>Cancel</button>
                 <button className="btn btn-primary" form="lead-form" disabled={busy}>Add lead</button>
               </>}>
          <form id="lead-form" onSubmit={addLead} className="stack" style={{ gap: 14 }}>
            {error && <Notice type="err">{error}</Notice>}
            <Field label="Customer name" required error={errors.name}><input className="input" value={adding.name} onChange={set('name')} required /></Field>
            <Field label="Mobile number" required error={errors.phone}><input className="input" inputMode="numeric" maxLength={10} value={adding.phone} onChange={set('phone')} required /></Field>
            <Field label="Email" error={errors.email}><input className="input" type="email" value={adding.email} onChange={set('email')} /></Field>
            <Field label="What they want" error={errors.message}><textarea className="textarea" rows={3} maxLength={1500} value={adding.message} onChange={set('message')} /></Field>
            <label className="checkline">
              <input type="checkbox" checked={adding.consent} onChange={(e) => setAdding((f) => ({ ...f, consent: e.target.checked }))} required />
              The customer agreed to be called by RNI.
            </label>
          </form>
        </Modal>
      )}

      {phone && <PhoneSystemModal onClose={() => setPhone(false)} />}

      {history && (
        <Modal title={`History: ${history.lead.name}`} onClose={() => setHistory(null)}>
          <h4 className="mb-1">Assignment</h4>
          {history.rows.length === 0 ? <p className="muted">Not assigned yet.</p> : (
            <ul className="stack" style={{ gap: 10 }}>
              {history.rows.map((h) => (
                <li key={h.id}>
                  <div className="strong small">{METHOD[h.method]}{h.to ? ` to ${h.to}` : ''}</div>
                  <div className="tiny muted">
                    {h.from ? `From ${h.from} · ` : ''}{h.by || 'Automatic'} · {new Date(h.at).toLocaleString('en-IN')}{h.reason ? ` · ${h.reason}` : ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {history.calls.length > 0 && (
            <>
              <h4 className="mb-1 mt-3">Calls</h4>
              <CallList calls={history.calls} />
            </>
          )}
          <h4 className="mb-1 mt-3">Timeline</h4>
          <LeadHistory events={history.history} />
          {!NO_REASSIGN.includes(history.status) && (
            <div className="mt-3">
              <ReassignPanel url={`/telecalling/leads/${history.lead.id}`} categories={history.recipient_categories}
                             onDone={() => { setHistory(null); return load(); }} />
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
