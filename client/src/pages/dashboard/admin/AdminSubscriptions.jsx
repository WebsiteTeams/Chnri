import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, PageLoader } from '../../../components/ui.jsx';
import { dayOnly } from '../../../utils/bankAuction.js';
import { Plus, Edit } from '../../../components/Icons.jsx';

const BLANK = { name: '', description: '', bankAuctionListings: true, bankAuctionQuota: 10, videoStudio: false, videoQuota: 10, periodDays: 365, price: '', active: true };

/** /dashboard/admin/subscriptions: the plans, and who holds them. There are no payments yet: a plan is granted here. */
export default function AdminSubscriptions() {
  const toast = useToast();
  const [plans, setPlans] = useState(null);
  const [subs, setSubs] = useState(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(null);
  const [grant, setGrant] = useState(null);

  const load = useCallback(() => {
    setError('');
    Promise.all([api.get('/admin/subscriptions/plans'), api.get('/admin/subscriptions', { params: { limit: 50 } })])
      .then(([p, s]) => { setPlans(p.data.data); setSubs(s.data.data); }).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function savePlan() {
    const body = { ...edit, price: edit.price === '' ? undefined : Number(edit.price), bankAuctionQuota: Number(edit.bankAuctionQuota), videoQuota: Number(edit.videoQuota), periodDays: Number(edit.periodDays) };
    try {
      if (edit.id) await api.put(`/admin/subscriptions/plans/${edit.id}`, body); else await api.post('/admin/subscriptions/plans', body);
      toast.success('Plan saved'); setEdit(null); load();
    } catch (e) { toast.error(errMsg(e)); }
  }
  async function revoke(s) {
    try { await api.post(`/admin/subscriptions/${s.id}/revoke`); toast.success('Revoked'); load(); } catch (e) { toast.error(errMsg(e)); }
  }

  if (error) return <LoadError message={error} onRetry={load} />;
  if (!plans || !subs) return <PageLoader label="Loading plans…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between wrap">
        <div>
          <h2>Plans and subscriptions</h2>
          <p className="muted small mt-1">A plan lets a person submit bank auction listings or make videos, up to its quota. It never approves a listing. <Link to="/dashboard/admin/bank-auctions" className="gold strong">Back to bank auctions</Link></p>
        </div>
        <button className="btn btn-primary" onClick={() => setEdit({ ...BLANK })}><Plus /> New plan</button>
      </div>

      <section className="card table-wrap" aria-label="Plans">
        <table className="tbl">
          <thead><tr><th>Plan</th><th>Bank auction listings</th><th>Videos</th><th>Period</th><th>Price</th><th>Status</th><th /></tr></thead>
          <tbody>{plans.length === 0 ? <tr><td colSpan={7}><Empty title="No plans yet">Create a plan, then grant it to the people who may submit.</Empty></td></tr> : plans.map((p) => (
            <tr key={p.id}>
              <td><div className="nm">{p.name}</div><div className="tiny muted">{p.description}</div></td>
              <td>{p.bankAuctionListings ? `${p.bankAuctionQuota} listings` : 'Not included'}</td>
              <td>{p.videoStudio ? `${p.videoQuota} videos` : 'Not included'}</td>
              <td>{p.periodDays} days</td>
              <td>{p.price != null ? `₹${p.price}` : '—'}</td>
              <td><span className={`badge ${p.active ? 'badge-green' : 'badge-outline'}`}>{p.active ? 'Active' : 'Inactive'}</span></td>
              <td className="row" style={{ gap: 6 }}>
                <button className="btn btn-xs btn-outline" onClick={() => setEdit({ ...p, price: p.price ?? '' })}><Edit /> Edit</button>
                <button className="btn btn-xs btn-primary" disabled={!p.active} onClick={() => setGrant({ plan: p, query: '', results: [], user: null, note: '' })}>Grant to a person</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </section>

      <section className="card table-wrap" aria-label="Subscriptions">
        <table className="tbl">
          <thead><tr><th>Person</th><th>Plan</th><th>Used</th><th>Valid until</th><th>Status</th><th /></tr></thead>
          <tbody>{subs.length === 0 ? <tr><td colSpan={6}><Empty title="Nobody holds a plan yet" /></td></tr> : subs.map((s) => (
            <tr key={s.id}>
              <td>{s.user?.name}<div className="tiny muted">{s.user?.email} · {s.user?.role}</div></td>
              <td>{s.plan}</td>
              <td>{s.used} of {s.quota} <span className="tiny muted">({s.remaining} left)</span>{s.videoQuota > 0 && <div className="tiny muted">Videos: {s.videoUsed} of {s.videoQuota}</div>}</td>
              <td className="nowrap">{dayOnly(s.endsAt)}</td>
              <td><span className={`badge ${s.active ? 'badge-green' : 'badge-outline'}`}>{s.status === 'REVOKED' ? 'Revoked' : s.active ? 'Active' : 'Expired'}</span></td>
              <td>{s.status === 'ACTIVE' && <button className="btn btn-xs btn-danger" onClick={() => revoke(s)}>Revoke</button>}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>

      {edit && (
        <Modal title={edit.id ? 'Edit plan' : 'New plan'} onClose={() => setEdit(null)} footer={<><button className="btn btn-outline" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={edit.name.trim().length < 2} onClick={savePlan}>Save plan</button></>}>
          <div className="form-grid">
            <Field label="Plan name" required className="full"><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={80} /></Field>
            <Field label="Description" className="full"><input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} maxLength={500} /></Field>
            <Field label="Bank auction listings in the plan"><input className="input" inputMode="numeric" value={edit.bankAuctionQuota} onChange={(e) => setEdit({ ...edit, bankAuctionQuota: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Videos in the plan (Video Studio)"><input className="input" inputMode="numeric" value={edit.videoQuota} onChange={(e) => setEdit({ ...edit, videoQuota: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Valid for (days)"><input className="input" inputMode="numeric" value={edit.periodDays} onChange={(e) => setEdit({ ...edit, periodDays: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Price (₹), for information"><input className="input" inputMode="numeric" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value.replace(/\D/g, '') })} /></Field>
          </div>
          <label className="checkline mt-2"><input type="checkbox" checked={edit.bankAuctionListings} onChange={(e) => setEdit({ ...edit, bankAuctionListings: e.target.checked })} /> Includes bank auction listings</label>
          <label className="checkline"><input type="checkbox" checked={!!edit.videoStudio} onChange={(e) => setEdit({ ...edit, videoStudio: e.target.checked })} /> Includes Video Studio</label>
          <label className="checkline"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active (can be granted)</label>
          <p className="tiny muted mt-2">Changing a plan never changes what people already hold: they keep the terms they were given.</p>
        </Modal>
      )}

      {grant && <GrantModal grant={grant} setGrant={setGrant} onDone={() => { setGrant(null); load(); }} />}
    </div>
  );
}

function GrantModal({ grant, setGrant, onDone }) {
  const toast = useToast();
  async function search() {
    try {
      const { data } = await api.get('/admin/users', { params: { q: grant.query, limit: 8 } });
      setGrant((g) => ({ ...g, results: (data.data || []).filter((u) => ['owner', 'agent', 'builder', 'service'].includes(u.role)) }));
    } catch (e) { toast.error(errMsg(e)); }
  }
  async function submit() {
    try {
      await api.post('/admin/subscriptions', { userId: grant.user.id, planId: grant.plan.id, note: grant.note || undefined });
      toast.success(`${grant.plan.name} granted to ${grant.user.name}`); onDone();
    } catch (e) { toast.error(errMsg(e)); }
  }
  return (
    <Modal title={`Grant "${grant.plan.name}"`} onClose={() => setGrant(null)} footer={<><button className="btn btn-outline" onClick={() => setGrant(null)}>Cancel</button><button className="btn btn-primary" disabled={!grant.user} onClick={submit}>Grant plan</button></>}>
      <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); search(); }}>
        <input className="input" placeholder="Search by name, email or mobile" aria-label="Search for a person" value={grant.query} onChange={(e) => setGrant((g) => ({ ...g, query: e.target.value }))} />
        <button className="btn btn-outline">Search</button>
      </form>
      <ul className="ba-pick mt-2">
        {grant.results.map((u) => (
          <li key={u.id}><button type="button" className={`btn btn-sm ${grant.user?.id === u.id ? 'btn-primary' : 'btn-outline'}`} onClick={() => setGrant((g) => ({ ...g, user: u }))}>{u.name} · {u.email} · {u.role}</button></li>
        ))}
        {grant.results.length === 0 && <li className="tiny muted">Search for an owner, agent, builder or service account.</li>}
      </ul>
      <Field label="Note (optional)" className="mt-2"><input className="input" value={grant.note} onChange={(e) => setGrant((g) => ({ ...g, note: e.target.value }))} maxLength={300} /></Field>
    </Modal>
  );
}
