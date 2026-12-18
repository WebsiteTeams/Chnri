import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api/client.js';
import { Empty, LoadError, PageLoader, Pagination } from '../../../components/ui.jsx';
import { FairaStatusBadge } from '../../../components/faira/FairaBadge.jsx';
import { Award, ArrowRight } from '../../../components/Icons.jsx';
import { shortDate, ROLE_LABEL } from '../../../utils/format.js';

const CARDS = [
  ['all', 'total', 'Total FAIRA members'],
  ['pending', 'pending', 'Pending verification'],
  ['verified', 'verified', 'Verified members'],
  ['rejected', 'rejected', 'Rejected applications'],
  ['expired', 'expired', 'Expired memberships'],
];

export default function AdminFaira() {
  const [summary, setSummary] = useState(null);
  const [status, setStatus] = useState('pending');
  const [role, setRole] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => { api.get('/admin/faira/summary').then((r) => setSummary(r.data.data)).catch(() => {}); }, []);
  useEffect(() => {
    setRows(null); setFailed(false);
    const t = setTimeout(() => {
      api.get('/admin/faira', { params: { status: status === 'all' ? undefined : status, role: role || undefined, q: q || undefined, page } })
        .then((r) => setRows(r.data)).catch(() => setFailed(true));
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [status, role, q, page]);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <h2 className="row" style={{ gap: 8 }}><Award style={{ width: 24, height: 24, color: 'var(--gold-600)' }} /> FAIRA Membership Verification</h2>
        <p className="muted small mt-1">Manual review of agent and builder FAIRA membership claims. Nothing is verified automatically.</p>
      </div>

      <div className="faira-sum">
        {CARDS.map(([key, field, label]) => (
          <button key={key} type="button" className={status === key ? 'on' : ''} onClick={() => { setStatus(key); setPage(1); }}>
            <b>{summary ? summary[field] : '–'}</b><span>{label}</span>
          </button>
        ))}
      </div>

      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <select className="select" style={{ maxWidth: 180 }} aria-label="Account type" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
          <option value="">Agents &amp; builders</option>
          <option value="agent">Agents</option>
          <option value="builder">Builders</option>
        </select>
        <select className="select" style={{ maxWidth: 200 }} aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="correction_required">Correction required</option>
          <option value="verified">Verified</option>
          <option value="rejected">Rejected</option>
          <option value="expired">Expired</option>
        </select>
        <input className="input" style={{ maxWidth: 280 }} placeholder="Search name or membership ID" aria-label="Search"
               value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>

      {failed ? <LoadError message="Could not load the requests." onRetry={() => setPage((p) => p)} />
        : rows === null ? <PageLoader label="Loading requests…" />
          : rows.data.length === 0 ? <Empty icon={Award} title="No requests match this filter" />
            : (
              <>
                <div className="card table-wrap">
                  <table className="tbl">
                    <thead>
                      <tr><th>Member</th><th>Account</th><th>FAIRA ID</th><th>Designation</th><th>Board</th><th>State</th><th>Submitted</th><th>Status</th><th></th></tr>
                    </thead>
                    <tbody>
                      {rows.data.map((r) => (
                        <tr key={r.user_id}>
                          <td className="nm">{r.name}</td>
                          <td className="small">{ROLE_LABEL[r.role] || r.role}</td>
                          <td className="small">{r.membership_id}</td>
                          <td className="small">{r.designation || '—'}</td>
                          <td className="small">{r.board_affiliation || '—'}</td>
                          <td className="small">{r.state || '—'}</td>
                          <td className="muted small nowrap">{shortDate(r.submitted_at)}</td>
                          <td><FairaStatusBadge status={r.status} /></td>
                          <td><Link to={`/dashboard/admin/faira/${r.user_id}`} className="btn btn-xs btn-primary">Review <ArrowRight style={{ width: 12, height: 12 }} /></Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={rows.page} pages={rows.pages} onChange={setPage} />
              </>
            )}
    </div>
  );
}
