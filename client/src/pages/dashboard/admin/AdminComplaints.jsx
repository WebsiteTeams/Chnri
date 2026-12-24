import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { CATEGORY, STATUS } from '../../../components/investment/Complaints.jsx';

export default function AdminComplaints() {
  const [status, setStatus] = useState('open');
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => { setFailed(false); api.get('/admin/investments/complaints', { params: { status } }).then((r) => setD(r.data)).catch(() => setFailed(true)); }, [status]);
  useEffect(load, [load]);
  const act = async (c, to) => {
    const note = to === 'in_review' ? undefined : window.prompt('Your response (the reporter will see this):');
    if (to !== 'in_review' && !note?.trim()) return;
    try { await api.post(`/admin/investments/complaints/${c.id}/decision`, { status: to, ...(note ? { note: note.trim() } : {}) }); setMsg(['ok', 'Saved.']); load(); } catch (e) { setMsg(['err', errMsg(e)]); }
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <select className="input" style={{ maxWidth: 220 }} value={status} onChange={(e) => { setD(null); setStatus(e.target.value); }}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
      {msg && <Notice type={msg[0]}>{msg[1]}</Notice>}
      {failed ? <LoadError message="Could not load complaints." onRetry={load} /> : !d ? <PageLoader label="Loading…" /> : d.data.length === 0 ? <Empty title="No complaints">Nothing with this status.</Empty> : d.data.map((c) => (
        <div key={c.id} className="card card-p stack" style={{ gap: 6 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><b>{c.complaintNo} · {CATEGORY[c.category]}</b><span className={`badge ${STATUS[c.status][1]}`}>{STATUS[c.status][0]}</span></div>
          <div className="tiny muted">By {c.reporter} ({c.reporterRole}){c.against ? ` · about ${c.against}` : ''} · {c.opportunity || c.agreementNo} · {new Date(c.createdAt).toLocaleDateString('en-IN')}</div>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{c.details}</p>
          {c.response && <div className="small"><b>Response:</b> {c.response}</div>}
          {['open', 'in_review'].includes(c.status) && <div className="row" style={{ gap: 6 }}>{c.status === 'open' && <button className="btn btn-xs btn-outline" onClick={() => act(c, 'in_review')}>Start review</button>}<button className="btn btn-xs btn-primary" onClick={() => act(c, 'resolved')}>Resolve</button><button className="btn btn-xs btn-outline" onClick={() => act(c, 'dismissed')}>Dismiss</button></div>}
        </div>))}
    </div>
  );
}
