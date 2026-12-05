import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import api from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Empty, LoadError, Pagination, SkeletonGrid } from '../components/ui.jsx';
import { Plus, Search, Users } from '../components/Icons.jsx';
import { KYC_STATUS, TENANT_STATUS } from '../utils/rentalCrm.js';
import { Area, Dialog, Input, Select, useForm, useLoad, useSubmit } from './forms.jsx';

const Badge = ({ set, value }) => <span className={`badge ${set[value][1]}`}>{set[value][0]}</span>;

export function TenantDialog({ org, properties, tenant, onClose, onDone }) {
  const state = useSubmit();
  const p = tenant?.profile || {};
  const [form, bind] = useForm({
    property_id: properties[0]?.id || '', name: tenant?.name || '', phone: tenant?.phone || '', email: tenant?.email || '',
    gender: p.gender || '', date_of_birth: p.date_of_birth || '', occupation: p.occupation || '', institution: p.institution || '', permanent_address: p.permanent_address || '',
    guardian_name: p.guardian?.name || '', guardian_relation: p.guardian?.relation || '', guardian_phone: p.guardian?.phone || '',
    emergency_name: tenant?.emergency.name || '', emergency_relation: tenant?.emergency.relation || '', emergency_phone: tenant?.emergency.phone || '',
  });
  const save = () => state.submit(async () => {
    const group = (prefix) => ({ name: form[`${prefix}_name`], relation: form[`${prefix}_relation`], phone: form[`${prefix}_phone`] });
    const body = {
      name: form.name, phone: form.phone, email: form.email, gender: form.gender, date_of_birth: form.date_of_birth, occupation: form.occupation,
      institution: form.institution, permanent_address: form.permanent_address, guardian: group('guardian'), emergency: group('emergency'),
    };
    const base = `/rentals/organizations/${org.id}/tenants`;
    const { data } = tenant ? await api.put(`${base}/${tenant.id}`, body) : await api.post(base, { ...body, property_id: form.property_id });
    await onDone(tenant ? 'Tenant saved' : 'Tenant registered', data.data);
  });
  const contact = (prefix, title) => (
    <fieldset className="rn-group">
      <legend>{title}</legend>
      <div className="rn-three">
        <Input label="Name" maxLength={120} {...bind(`${prefix}_name`)} />
        <Input label="Relation" maxLength={60} {...bind(`${prefix}_relation`)} />
        <Input label="Phone" type="tel" error={state.fields[`${prefix}.phone`]} {...bind(`${prefix}_phone`)} />
      </div>
    </fieldset>
  );
  return (
    <Dialog title={tenant ? `Edit ${tenant.name}` : 'Register a tenant'} onClose={onClose} state={state} onSubmit={save} label={tenant ? 'Save' : 'Register'}>
      {!tenant && <Select label="Property" required error={state.fields.property_id} options={properties.map((x) => [x.id, x.name])} {...bind('property_id')} />}
      <div className="rn-two">
        <Input label="Full name" required maxLength={120} error={state.fields.name} {...bind('name')} />
        <Input label="Phone" required type="tel" error={state.fields.phone} {...bind('phone')} />
        <Input label="Email" type="email" error={state.fields.email} {...bind('email')} />
        <Select label="Gender" options={[['', 'Not recorded'], ['female', 'Female'], ['male', 'Male'], ['other', 'Other']]} {...bind('gender')} />
        <Input label="Date of birth" type="date" error={state.fields.date_of_birth} {...bind('date_of_birth')} />
        <Input label="Occupation" maxLength={120} {...bind('occupation')} />
        <Input label="Company or college" maxLength={160} {...bind('institution')} />
      </div>
      <Area label="Permanent address" hint="Stored encrypted" maxLength={600} {...bind('permanent_address')} />
      {contact('guardian', 'Guardian')}
      {contact('emergency', 'Emergency contact')}
    </Dialog>
  );
}

export default function Tenants() {
  const { org, properties } = useOutletContext();
  const toast = useToast();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [typed, setTyped] = useState(params.get('q') || '');
  const [adding, setAdding] = useState(false);
  const allowed = org.permissions.includes('tenant.view');
  const query = params.toString();
  const { data, error, reload } = useLoad(allowed ? `/rentals/organizations/${org.id}/tenants?limit=20&${query}` : null);

  const set = (key, value) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    return next;
  }, { replace: true });
  useEffect(() => {
    if (typed === (params.get('q') || '')) return undefined;
    const timer = setTimeout(() => set('q', typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!allowed) return <Navigate to="/rentals" replace />;
  const canAdd = org.permissions.includes('tenant.manage') && properties.length > 0;
  const select = (key, label, options) => <select className="select" aria-label={label} value={params.get(key) || ''} onChange={(e) => set(key, e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div><h2>Tenants</h2>{data && <p className="muted small">{data.pagination.total} found</p>}</div>
        {canAdd && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Plus /> Register tenant</button>}
      </div>
      <div className="rn-filters">
        <div className="input-icon rn-grow"><Search /><input className="input" type="search" placeholder="Search name, phone or email" aria-label="Search tenants" value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
        {select('status', 'Status', [['', 'Any status'], ...Object.entries(TENANT_STATUS).map(([k, v]) => [k, v[0]])])}
        {select('property', 'Property', [['', 'All properties'], ...properties.map((p) => [p.id, p.name])])}
        {select('sort', 'Sort by', [['', 'Name A–Z'], ['newest', 'Newest first']])}
      </div>
      {error ? <LoadError message={error} onRetry={reload} /> : !data ? <SkeletonGrid count={3} cols="g-3" />
        : data.data.length === 0 ? <Empty icon={Users} title="No tenants found">Register a tenant here, or convert an enquiry.</Empty> : (
          <section className="card rn-table-wrap">
            <table className="tbl rn-tbl">
              <thead><tr><th>Tenant</th><th>Phone</th><th>Staying in</th><th>Status</th><th>Identity</th></tr></thead>
              <tbody>
                {data.data.map((t) => (
                  <tr key={t.id}>
                    <td><Link className="strong" to={`/rentals/tenants/${t.id}`}>{t.name}</Link></td>
                    <td><a href={`tel:${t.phone}`}>{t.phone}</a></td>
                    <td>{t.current || '—'}</td>
                    <td><Badge set={TENANT_STATUS} value={t.status} /></td>
                    <td><Badge set={KYC_STATUS} value={t.kyc_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      {data && <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={(n) => set('page', n > 1 ? String(n) : '')} />}
      {adding && <TenantDialog org={org} properties={properties} onClose={() => setAdding(false)}
                               onDone={async (message, tenant) => { toast.success(message); setAdding(false); nav(`/rentals/tenants/${tenant.id}`); }} />}
    </div>
  );
}
