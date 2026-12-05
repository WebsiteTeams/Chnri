// Organization settings, and the platform admin's list of every organization.
import { useCallback, useEffect, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, PageLoader, Pagination } from '../components/ui.jsx';
import { Building } from '../components/Icons.jsx';
import OrganizationForm from './OrganizationForm.jsx';

export function RentalSettings() {
  const { org, reload } = useOutletContext();
  const toast = useToast();
  if (!org.permissions.includes('org.manage')) return <Navigate to="/rentals" replace />;
  return (
    <div className="stack rn-form" style={{ gap: 18 }}>
      <h2>Organization</h2>
      <section className="card card-p">
        <OrganizationForm key={org.id} organization={org} submitLabel="Save changes" onSaved={async () => { toast.success('Saved'); await reload(); }} />
      </section>
    </div>
  );
}

export function RentalPlatform() {
  const { me, reload } = useOutletContext();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [target, setTarget] = useState(null);
  const [reason, setReason] = useState('');
  const load = useCallback(() => api.get('/rentals/organizations', { params: { page, limit: 20, q } })
    .then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errMsg(e))), [page, q]);
  useEffect(() => { if (me.is_platform_admin) load(); }, [load, me.is_platform_admin]);

  if (!me.is_platform_admin) return <Navigate to="/rentals" replace />;
  if (error && !data) return <LoadError message={error} onRetry={load} />;
  if (!data) return <PageLoader />;
  const next = target?.status === 'active' ? 'suspended' : 'active';

  async function change(e) {
    e.preventDefault();
    try {
      await api.put(`/rentals/organizations/${target.id}/status`, { status: next, reason });
      toast.success(next === 'active' ? 'Reactivated' : 'Suspended');
      setTarget(null);
      setReason('');
      await load();
      await reload();
    } catch (err) { toast.error(errMsg(err)); }
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <h2>All organizations</h2>
      <input className="input" type="search" placeholder="Search by name" aria-label="Search organizations" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      {data.data.length === 0 ? <Empty icon={Building} title="No organizations found" /> : (
        <section className="card rn-table-wrap">
          <table className="tbl rn-tbl">
            <thead><tr><th>Organization</th><th>Owner</th><th>Properties</th><th>Status</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {data.data.map((o) => (
                <tr key={o.id}>
                  <td className="strong">{o.name}</td>
                  <td>{o.owner.name}<div className="tiny muted">{o.owner.email}</div></td>
                  <td>{o.properties}</td>
                  <td><span className={`badge ${o.status === 'active' ? 'badge-green' : 'badge-red'}`}>{o.status === 'active' ? 'Active' : 'Suspended'}</span></td>
                  <td><button type="button" className="btn btn-sm btn-outline" onClick={() => setTarget(o)}>{o.status === 'active' ? 'Suspend' : 'Reactivate'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={setPage} />
      {target && (
        <Modal title={`${next === 'active' ? 'Reactivate' : 'Suspend'} ${target.name}?`} onClose={() => setTarget(null)}>
          <form className="stack" onSubmit={change}>
            <Field label="Reason" required hint="Kept in the audit log"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
            <div className="row rn-dialog-foot" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-outline" onClick={() => setTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={reason.trim().length < 3}>{next === 'active' ? 'Reactivate' : 'Suspend'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
