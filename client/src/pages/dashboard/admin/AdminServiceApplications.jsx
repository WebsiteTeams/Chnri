import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, PageLoader, Pagination } from '../../../components/ui.jsx';
import { timeAgo, titleCase } from '../../../utils/format.js';
import { Wrench, ArrowRight, Search } from '../../../components/Icons.jsx';
import { useStaffBase } from '../../../staff/staffBase.js';
import { LIFECYCLE, TRACK_STATUS, PROFESSIONS, QUEUE_VIEWS } from '../../../utils/serviceProvider.js';

const track = (status) => {
  const [label, cls] = TRACK_STATUS[status] || TRACK_STATUS.not_submitted;
  return <span className={`badge ${cls}`}>{label}</span>;
};

export default function AdminServiceApplications() {
  const base = useStaffBase();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') || 'submitted';
  const filters = { q: params.get('q') || '', category: params.get('category') || '', reviewer: params.get('reviewer') || '', priority: params.get('priority') || '' };
  const page = Number(params.get('page')) || 1;
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState('');
  const [search, setSearch] = useState(filters.q);

  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries({ page: '', ...patch })) { if (v) next.set(k, v); else next.delete(k); }
    setParams(next, { replace: true });
  };

  const load = useCallback(() => {
    setFailed(''); setResult(null);
    const query = Object.fromEntries(new URLSearchParams(params));
    api.get('/admin/service-applications', { params: { ...query, view: query.view || 'submitted' } })
      .then((r) => setResult(r.data)).catch((e) => setFailed(errMsg(e, 'Applications could not be loaded')));
  }, [params]);
  useEffect(load, [load]);

  const rows = result?.data;
  const pages = result ? Math.ceil(result.meta.total / result.meta.limit) : 0;
  const select = (key, label, options) => (
    <select className="select" style={{ maxWidth: 230 }} aria-label={label} value={filters[key]} onChange={(e) => set({ [key]: e.target.value })}>
      <option value="">{label}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div>
        <h2>Service provider applications</h2>
        <p className="muted small mt-1">What is checked depends on the profession. You see only the providers assigned to you.</p>
      </div>

      <div className="pills" style={{ flexWrap: 'wrap' }} role="tablist">
        {QUEUE_VIEWS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={view === key} className={`pill ${view === key ? 'on' : ''}`} onClick={() => set({ view: key })}>
            {label}{result?.counts ? ` (${result.counts[key] ?? 0})` : ''}
          </button>
        ))}
      </div>

      <form className="row" style={{ gap: 10, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); set({ q: search.trim() }); }}>
        <div className="input-icon" style={{ flex: '1 1 240px' }}>
          <Search /><input className="input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email, phone or business name" aria-label="Search applications" />
        </div>
        <button className="btn btn-dark btn-sm">Search</button>
        {select('category', 'All professions', PROFESSIONS)}
        {select('reviewer', 'Any reviewer', [['me', 'Assigned to me'], ['none', 'Unassigned']])}
        {select('priority', 'Any priority', [['high', 'High priority'], ['normal', 'Normal priority']])}
      </form>

      {failed ? <LoadError message={failed} onRetry={load} /> : !rows ? <PageLoader label="Loading applications…" /> : rows.length === 0 ? (
        <Empty icon={Wrench} title="No applications here">Try another tab or clear the filters.</Empty>
      ) : (
        <div className="card table-wrap">
          <table className="tbl tbl-tight">
            <thead>
              <tr><th>Provider</th><th>Profession and legal entity</th><th>Submitted</th><th>Identity</th><th>Qualification</th><th>Reviewer</th><th>Status and priority</th></tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const [label, cls] = LIFECYCLE[p.lifecycleStatus] || LIFECYCLE.draft;
                return (
                  <tr key={p.id}>
                    <td><Link to={`${base}/service-providers/${p.userId}`} className="nm">{p.name}</Link><div className="tiny muted">{p.email} · {p.phone}</div>{p.userStatus === 'suspended' && <span className="badge badge-red">Suspended</span>}<div className="mt-1"><Link to={`${base}/service-providers/${p.userId}`} className="btn btn-xs btn-primary">Review <ArrowRight style={{ width: 12, height: 12 }} /></Link></div></td>
                    <td className="small">{p.categoryLabel || '—'}<div className="tiny muted">{p.legalEntityName || '—'}{p.entityType ? ` · ${titleCase(p.entityType.replace(/_/g, ' '))}` : ''}</div></td>
                    <td className="muted small nowrap">{p.submittedAt ? timeAgo(p.submittedAt) : '—'}</td>
                    <td>{track(p.identityStatus)}</td>
                    <td>{p.qualificationApplicable ? <>{track(p.qualificationStatus)}<div className="tiny muted">{p.qualificationRequirement}</div></> : <span className="tiny muted">Not applicable</span>}</td>
                    <td className="small">{p.reviewer?.name || <span className="muted">Unassigned</span>}</td>
                    <td><span className={`badge ${cls}`}>{label}</span><div className="mt-1">{p.priority === 'high' ? <span className="badge badge-red">High priority</span> : <span className="tiny muted">Normal priority</span>}</div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pages={pages} onChange={(p) => set({ page: String(p) })} />
    </div>
  );
}
