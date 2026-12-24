import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, Pagination, SkeletonGrid } from '../../../components/ui.jsx';
import { chip } from '../../../components/services/FormKit.jsx';
import { shortDate } from '../../../utils/format.js';

const HOME_STATUSES = ['', 'submitted', 'active', 'rejected', 'suspended', 'draft'];
const PRO_STATUSES = ['', 'submitted', 'under_review', 'active', 'rejected', 'suspended', 'draft'];

/** Providers by division. Home applications are decided here; professional ones open the existing review page. */
export default function AdminServiceDivisions() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const division = sp.get('division') === 'professional' ? 'professional' : 'home';
  const status = sp.get('status') || '';
  const page = Number(sp.get('page')) || 1;
  const q = sp.get('q') || '';
  const [text, setText] = useState(q);
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [act, setAct] = useState(null); // { row, kind }
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setRes(null); setError('');
    const params = { division, limit: 15 };
    if (status) params.status = status;
    if (q) params.q = q;
    if (page > 1) params.page = page;
    return api.get('/service-verification/queue', { params }).then((r) => setRes(r.data)).catch((e) => setError(errMsg(e)));
  }, [division, status, q, page]);
  useEffect(() => { load(); }, [load]);

  const set = (patch) => setSp(Object.fromEntries(Object.entries({ division, status, q, ...patch }).filter(([, v]) => v)));

  async function run(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const body = ['reject', 'suspend'].includes(act.kind) ? { reason } : {};
      await api.post(`/service-verification/${act.row.user_id}/divisions/home/${act.kind}`, body);
      toast.success('Done'); setAct(null); setReason(''); await load();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }

  const statuses = division === 'home' ? HOME_STATUSES : PRO_STATUSES;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div><h2>Providers by division</h2><p className="muted small mt-1">Each division is verified on its own.</p></div>
        <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); set({ q: text.trim(), page: '' }); }}>
          <input className="input" placeholder="Name, email or phone" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search" />
          <button className="btn btn-outline">Search</button>
        </form>
      </div>

      <div className="pills">
        <button className={`pill ${division === 'home' ? 'on' : ''}`} onClick={() => set({ division: 'home', status: '', page: '' })}>Home services</button>
        <button className={`pill ${division === 'professional' ? 'on' : ''}`} onClick={() => set({ division: 'professional', status: '', page: '' })}>Professional services</button>
      </div>
      <div className="pills">
        {statuses.map((s) => <button key={s || 'all'} className={`pill ${status === s ? 'on' : ''}`} onClick={() => set({ status: s, page: '' })}>{s ? chip(s)[0] + (s === 'under_review' ? ' (docs)' : '') : 'All'}</button>)}
      </div>

      {error ? <LoadError message={error} onRetry={load} /> : !res ? <SkeletonGrid count={4} cols="g-2" /> : res.data.length === 0 ? <Empty title="No providers here">Nothing matches this filter.</Empty> : (
        <div className="stack" style={{ gap: 10 }}>
          {res.data.map((r) => {
            const st = r.division_status[division];
            const [label, cls] = chip(st);
            const both = r.divisions.length > 1;
            return (
              <div key={r.user_id} className="card card-p">
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <b>{r.name}</b> <span className="muted small">· {r.email} · {r.phone}</span>
                    <div className="tiny muted mt-1">
                      {r.divisions.map((d) => `${d === 'home' ? 'Home' : 'Professional'}: ${chip(r.division_status[d])[0]}`).join(' · ')}
                      {both ? ' (both divisions)' : ''} · Identity: {String(r.identity_status || '').replace(/_/g, ' ')}
                      {r.submitted_at ? ` · Submitted ${shortDate(r.submitted_at)}` : ''}
                    </div>
                    {r.reason && <div className="tiny" style={{ color: 'var(--red, #c0392b)' }}>{r.reason}</div>}
                  </div>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <span className={`badge ${cls}`}>{label}</span>
                    <Link className="btn btn-xs btn-outline" to={`/dashboard/admin/service-providers/${r.user_id}`}>Open documents</Link>
                    {division === 'home' && st === 'submitted' && <>
                      <button className="btn btn-xs btn-primary" disabled={r.identity_status !== 'verified'} title={r.identity_status !== 'verified' ? 'Verify identity first' : ''} onClick={() => { setAct({ row: r, kind: 'approve' }); setErr(''); }}>Approve</button>
                      <button className="btn btn-xs btn-outline" onClick={() => { setAct({ row: r, kind: 'reject' }); setErr(''); setReason(''); }}>Reject</button>
                    </>}
                    {division === 'home' && st === 'active' && <button className="btn btn-xs btn-outline" onClick={() => { setAct({ row: r, kind: 'suspend' }); setErr(''); setReason(''); }}>Suspend</button>}
                    {division === 'home' && st === 'suspended' && <button className="btn btn-xs btn-primary" onClick={() => { setAct({ row: r, kind: 'reactivate' }); setErr(''); }}>Reactivate</button>}
                  </div>
                </div>
              </div>
            );
          })}
          <Pagination page={res.page} pages={res.pages} onChange={(p) => set({ page: String(p) })} />
        </div>
      )}

      {act && (
        <Modal title={`${act.kind[0].toUpperCase()}${act.kind.slice(1)}: ${act.row.name}`} onClose={() => setAct(null)}
          footer={<><button type="button" className="btn btn-ghost" onClick={() => setAct(null)}>Cancel</button><button className="btn btn-primary" form="div-act" disabled={busy}>{busy ? <span className="spinner" /> : 'Confirm'}</button></>}>
          <form id="div-act" className="stack" onSubmit={run}>
            {err && <Notice type="err">{err}</Notice>}
            {['reject', 'suspend'].includes(act.kind)
              ? <Field label="Reason (shown to the provider)" required><textarea className="textarea" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              : <p>{act.kind === 'approve' ? 'Approve home services for this provider? They can then publish their business.' : 'Reactivate this provider\'s home services?'}</p>}
          </form>
        </Modal>
      )}
    </div>
  );
}
